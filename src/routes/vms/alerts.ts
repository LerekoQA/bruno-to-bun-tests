import { zValidator } from "@hono/zod-validator";
import * as Sentry from "@sentry/bun";
import { Hono } from "hono";
import { z } from "zod";

import { getAuraClient } from "@/aura";
import { AuraCalloutStatus, auraStatusReviewLog } from "@/aura/calloutStatus";
import { getAccessibleSiteIds } from "@/db/queries/sites";
import { fetchAlertChangesSince, getEscalatedAlerts, getUnreviewedAlerts } from "@/db/queries/timescale/alert";
import { getAlertByIdTs, getLatestReviewByAlertIds } from "@/db/queries/timescale/eventDetail";
import {
  bulkUpdateAlertsStatus,
  getAlertById,
  getAlertsByIds,
  ReviewableAlertSchema,
  searchAlerts,
  updateAlertAuraCallout,
  updateAlertImproveAccuracyFlag,
  updateAlertStatus,
} from "@/elastic/alert";
import { logBulkUpdateAlertsActivity, logVmsUserActivity } from "@/elastic/userActivity";
import { getVideoByAlertId } from "@/elastic/video";
import { canVmsAccessSites } from "@/guards/vmsAccess";
import { hasWebRole } from "@/guards/webRole";
import type { VmsValidatedVariables } from "@/middleware/decodeVmsUser";
import type { ModelId } from "@/models/common/modelId";
import { ReviewLogEntrySchema } from "@/models/elastic/alert";
import { ReviewStatus } from "@/models/elastic/event";
import { ActionType } from "@/models/elastic/userActivity";
import { UserRole } from "@/models/user/userRole.enum";
import type { VmsAlert } from "@/models/vms/alert.model";
import { enrichSiteAlerts } from "@/realtime/alertStream/reader";
import { toStreamAlertRow } from "@/realtime/alertStream/streamPayload";
import { getAlertImageUrl, getAlertVideoUrl, getSecondaryAlertImageUrl } from "@/s3";
import { fetchAlertHistory } from "@/util/alertHistory";
import { logAlertExportQueued } from "@/util/alertReviewLog";
import { buildAlertThumbnailUrl } from "@/util/alertThumbnailToken";
import { attachAlertThumbnailUrls } from "@/util/alertThumbnailUrls";
import { pushToExportQueue } from "@/util/cache";
import { AuraApiError } from "@/util/errors";
import { logger as baseLogger } from "@/util/logger";
import { ONE_DAY_MS } from "@/util/time";
import { isUuidV7, uuidv7ToMs } from "@/util/uuidv7";
import { buildQueryCursor, zQueryArray, zQueryCursor, zQueryId, zQueryNumber, zQueryValidator } from "@/util/zodHelpers";

const logger = baseLogger.child({ label: "VMS-ALERTS" });

const userActionableStatuses = [ReviewStatus.Unreviewed, ReviewStatus.Escalated, ReviewStatus.Resolved, ReviewStatus.Done];
// Bulk input accepts escalate_all (single-alert route uses escalated); persisted as "escalated".
const bulkActionableStatuses = [ReviewStatus.Unreviewed, ReviewStatus.EscalateAll, ReviewStatus.Resolved, ReviewStatus.Done];
const noteRequiredStatuses: ReadonlyArray<ReviewStatus> = [ReviewStatus.Escalated, ReviewStatus.Resolved];

// More changes than this in one catch-up window means the client is cheaper off resyncing from the
// full unreviewed/escalated feeds than replaying the delta.
const CHANGES_MAX_ROWS = 500;

const StatusUpdateBodySchema = z
  .object({
    status: z.enum(userActionableStatuses),
    note: z.string().trim().min(1).optional(),
  })
  .refine(data => !noteRequiredStatuses.includes(data.status) || !!data.note, {
    message: `note is required when status is one of: ${noteRequiredStatuses.join(", ")}`,
    path: ["note"],
  });

// Resolve a request's site scope: the access-checked requested sites, or all the user's sites when
// none given. Returns null if access is denied.
async function resolveScopedSiteIds(siteIds: ModelId[] | undefined, userId: ModelId, orgIds: ModelId[]): Promise<ModelId[] | null> {
  if (siteIds?.length) {
    return (await canVmsAccessSites(siteIds, userId, orgIds)) ? siteIds : null;
  }
  return getAccessibleSiteIds(userId, orgIds);
}

const alertsRouter = new Hono<{ Variables: VmsValidatedVariables }>();

// TODO: still served from Elastic
alertsRouter.get(
  "/",
  zQueryValidator(
    z.object({
      siteIds: zQueryArray(zQueryId).optional(),
      sensorIds: zQueryArray(zQueryId).optional(),
      statuses: zQueryArray(z.string()).optional(),
      startTime: zQueryNumber.optional(),
      endTime: zQueryNumber.optional(),
      limit: zQueryNumber.default(50),
      cursor: zQueryCursor(z.object({ created: z.number(), trackId: z.string() })),
    }),
  ),
  async c => {
    const { userId } = c.get("user");
    const { orgIds } = c.get("claims");
    const { limit, cursor, ...filters } = c.req.valid("query");

    try {
      const scopedSiteIds = await resolveScopedSiteIds(filters.siteIds, userId, orgIds);
      if (scopedSiteIds === null) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }
      if (!scopedSiteIds.length) {
        return c.json({ totalAlerts: 0, alerts: [] });
      }

      const { alerts, totalAlerts, timeTakenMs, nextCursor } = await searchAlerts(
        orgIds,
        { ...filters, siteIds: scopedSiteIds },
        { cursor, limit },
      );
      logger.debug(`Found ${alerts.length} alerts in ${timeTakenMs}ms`);

      const alertsWithUrls = await Promise.all(
        alerts.map(async ({ filePath, vaFilename, vfFilename, s3Bucket, ...rest }) => ({
          ...rest,
          thumbnailUrl: await buildAlertThumbnailUrl(filePath, vaFilename, s3Bucket),
        })),
      );

      return c.json({
        totalAlerts,
        cursor: nextCursor ? buildQueryCursor(nextCursor) : undefined,
        alerts: alertsWithUrls,
      });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to search alerts" }, 500);
    }
  },
);

alertsRouter.get(
  "/escalated",
  zQueryValidator(
    z.object({
      siteIds: zQueryArray(zQueryId).optional(),
      limit: zQueryNumber.default(1000),
      startTime: zQueryNumber.optional(),
    }),
  ),
  async c => {
    const { userId } = c.get("user");
    const { orgIds } = c.get("claims");
    const { siteIds, limit, startTime } = c.req.valid("query");

    try {
      const scopedSiteIds = await resolveScopedSiteIds(siteIds, userId, orgIds);
      if (scopedSiteIds === null) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }
      if (!scopedSiteIds.length) {
        return c.json({ totalAlerts: 0, alerts: [] });
      }

      const rows = await getEscalatedAlerts(scopedSiteIds, limit, startTime);
      const alerts: VmsAlert[] = await attachAlertThumbnailUrls(rows);
      return c.json({ totalAlerts: alerts.length, alerts });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to fetch escalated alerts" }, 500);
    }
  },
);

alertsRouter.get(
  "/unreviewed",
  zQueryValidator(
    z.object({
      siteIds: zQueryArray(zQueryId).optional(),
      limit: zQueryNumber.default(1000),
      startTime: zQueryNumber.optional(),
    }),
  ),
  async c => {
    const { userId } = c.get("user");
    const { orgIds } = c.get("claims");
    const { siteIds, limit, startTime } = c.req.valid("query");

    try {
      const scopedSiteIds = await resolveScopedSiteIds(siteIds, userId, orgIds);
      if (scopedSiteIds === null) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }
      if (!scopedSiteIds.length) {
        return c.json({ totalAlerts: 0, alerts: [] });
      }

      const rows = await getUnreviewedAlerts(scopedSiteIds, limit, startTime);
      const alerts: VmsAlert[] = await attachAlertThumbnailUrls(rows);
      return c.json({ totalAlerts: alerts.length, alerts });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to fetch unreviewed alerts" }, 500);
    }
  },
);

alertsRouter.get(
  "/changes",
  zQueryValidator(
    z.object({
      since: zQueryNumber,
      siteIds: zQueryArray(zQueryId).optional(),
    }),
  ),
  async c => {
    const { userId } = c.get("user");
    const { orgIds } = c.get("claims");
    const { since, siteIds } = c.req.valid("query");

    try {
      const scopedSiteIds = await resolveScopedSiteIds(siteIds, userId, orgIds);
      if (scopedSiteIds === null) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      if (!scopedSiteIds.length) {
        return c.json({ truncated: false, alerts: [] });
      }

      // The change feeds are id-bounded to the last 24h, so an older window would silently miss
      // rows. `truncated` tells the client to resync from the full feeds instead.
      if (since < Date.now() - ONE_DAY_MS) {
        return c.json({ truncated: true, alerts: [] });
      }

      const rows = await fetchAlertChangesSince(new Date(since), scopedSiteIds);

      if (rows.length > CHANGES_MAX_ROWS) {
        return c.json({ truncated: true, alerts: [] });
      }

      const alerts = await enrichSiteAlerts(rows.map(toStreamAlertRow));
      return c.json({ truncated: false, alerts });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to fetch alert changes" }, 500);
    }
  },
);

// Content/media served from Elastic; review state comes from Timescale so it matches the queue feeds.
alertsRouter.get("/:alertId", zValidator("param", z.object({ alertId: z.string() })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { alertId } = c.req.valid("param");

  try {
    const alert = await getAlertById(alertId);
    if (!alert) {
      return c.json({ errorMessage: "Alert not found" }, 404);
    }

    const canAccessSite = await canVmsAccessSites([alert.siteId], userId, orgIds);
    if (!canAccessSite) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const { filePath, vaFilename, vfFilename, s3Bucket, s3BucketSecondary, ...rest } = alert;
    const fromTs = isUuidV7(alertId);
    const [video, review] = await Promise.all([
      getVideoByAlertId(alertId, { gte: alert.created }),
      fromTs ? getLatestReviewByAlertIds([alertId]).then(m => m.get(alertId)) : undefined,
    ]);
    // Review state comes from Timescale event_review — the same store the queue feeds read — so the
    // detail's dismiss affordance can't contradict the list when Elastic lags the dual-write. No review
    // row means unreviewed (matching the queue anti-join); legacy non-UUIDv7 alerts keep their ES fields.
    const reviewOverride = fromTs
      ? {
          reviewStatus: review?.reviewStatus ?? ReviewStatus.Unreviewed,
          reviewUserId: review?.reviewUserId ?? undefined,
          reviewUsername: review?.reviewUsername ?? undefined,
          reviewLogs: z.array(ReviewLogEntrySchema).safeParse(review?.reviewLogs ?? []).data ?? [],
        }
      : {};

    return c.json({
      ...rest,
      ...reviewOverride,
      imageUrl: getAlertImageUrl(filePath, vaFilename, s3Bucket),
      videoUrl: getAlertVideoUrl(filePath, s3Bucket, video?.videoFilename),
      imageUrlSecondary: s3BucketSecondary ? getSecondaryAlertImageUrl(filePath, vaFilename, s3BucketSecondary) : null,
      videoWidth: video?.videoWidth,
      videoHeight: video?.videoHeight,
    });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to get alert" }, 500);
  }
});

alertsRouter.get(
  "/:alertId/history",
  zValidator("param", z.object({ alertId: z.string().refine(isUuidV7, "Expected a UUIDv7 alert id") })),
  async c => {
    const { userId } = c.get("user");
    const { orgIds } = c.get("claims");
    const { alertId } = c.req.valid("param");

    try {
      const alert = await getAlertByIdTs(alertId);

      if (!alert) {
        return c.json({ errorMessage: "Alert not found" }, 404);
      }

      if (!(await canVmsAccessSites([alert.siteId], userId, orgIds))) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const records = await fetchAlertHistory({ siteId: alert.siteId, targetEventId: alert.eventId, center: uuidv7ToMs(alertId) });
      return c.json({ records });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to load alert history" }, 500);
    }
  },
);

alertsRouter.put(
  "/:alertId/status",
  zValidator("param", z.object({ alertId: z.string() })),
  zValidator("json", StatusUpdateBodySchema),
  async c => {
    const { orgIds, roles } = c.get("claims");
    const user = c.get("user");
    const { alertId } = c.req.valid("param");
    const { status, note } = c.req.valid("json");

    try {
      if (status === ReviewStatus.Escalated && !hasWebRole(roles, UserRole.WebAlertEscalations)) {
        return c.json({ errorMessage: "Forbidden: web_alert_escalations role required" }, 403);
      }

      const existing = await getAlertById(alertId);
      if (!existing) {
        return c.json({ errorMessage: "Alert not found" }, 404);
      }

      const canAccessSite = await canVmsAccessSites([existing.siteId], user.userId, orgIds);
      if (!canAccessSite) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      await updateAlertStatus(existing, status, user.userId, user.username, note);
      return c.json({ ...existing, reviewStatus: status });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to update alert status" }, 500);
    }
  },
);

alertsRouter.put(
  "/bulk-status",
  zValidator(
    "json",
    z.object({
      // The site can empty out between render and click — tolerate an empty list as a no-op instead of 400.
      alertIds: z.array(z.string().min(1)),
      status: z.enum(bulkActionableStatuses),
      note: z.string().trim().min(1),
    }),
  ),
  async c => {
    const user = c.get("user");
    const { orgIds, roles } = c.get("claims");
    const { alertIds, status, note } = c.req.valid("json");

    try {
      if (status === ReviewStatus.Done) {
        if (!hasWebRole(roles, UserRole.WebBulkDismissAction)) {
          return c.json({ errorMessage: `Forbidden: ${UserRole.WebBulkDismissAction} role required` }, 403);
        }
      } else if (!hasWebRole(roles, UserRole.WebBulkActions)) {
        return c.json({ errorMessage: `Forbidden: ${UserRole.WebBulkActions} role required` }, 403);
      }
      if (status === ReviewStatus.EscalateAll && !hasWebRole(roles, UserRole.WebAlertEscalations)) {
        return c.json({ errorMessage: `Forbidden: ${UserRole.WebAlertEscalations} role required` }, 403);
      }

      // Bulk dismiss runs over a live queue, so some ids will already have left the index by the time
      // this lands. Action the alerts that exist rather than failing the whole batch on a 404 — that just
      // makes the group reappear on the operator. Ids not found are simply absent from `updatedAlertIds`.
      const alerts = await getAlertsByIds(alertIds, ReviewableAlertSchema);
      if (alerts.length === 0) {
        return c.json({ succeeded: 0, failed: 0, updatedAlertIds: [] });
      }

      const siteIds = Array.from(new Set(alerts.map(a => a.siteId)));
      const canAccess = await canVmsAccessSites(siteIds, user.userId, orgIds);
      if (!canAccess) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const { succeeded, failed, failedIds } = await bulkUpdateAlertsStatus(alerts, status, user.userId, user.username, note);

      if (failedIds.length > 0) {
        logger.warn(`bulk-status: ${failedIds.length} alerts failed to update: ${failedIds.join(", ")}`);
      }

      void logBulkUpdateAlertsActivity(
        {
          byUserId: user.userId,
          byUsername: user.username,
          activityDetail: { status, note, alertCount: alerts.length, siteIds, succeeded, failed },
        },
        logger,
      );

      const failedSet = new Set(failedIds);
      return c.json({ succeeded, failed, updatedAlertIds: alerts.map(a => a.id).filter(id => !failedSet.has(id)) });
    } catch (err) {
      Sentry.captureException(err);
      logger.error(err);
      return c.json({ errorMessage: "Failed to bulk-update alert status" }, 500);
    }
  },
);

alertsRouter.put(
  "/:alertId/flag",
  zValidator("param", z.object({ alertId: z.string() })),
  zValidator(
    "json",
    z.object({
      flagged: z.boolean(),
      reason: z.string().optional(),
    }),
  ),
  async c => {
    const { orgIds } = c.get("claims");
    const user = c.get("user");
    const { alertId } = c.req.valid("param");
    const { flagged, reason } = c.req.valid("json");

    try {
      const existing = await getAlertById(alertId);
      if (!existing) {
        return c.json({ errorMessage: "Alert not found" }, 404);
      }

      const canAccessSite = await canVmsAccessSites([existing.siteId], user.userId, orgIds);
      if (!canAccessSite) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      await updateAlertImproveAccuracyFlag(existing, flagged, user.userId, user.username, reason);
      return c.json({ ...existing, improveAccuracyFlag: flagged });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to update alert flag" }, 500);
    }
  },
);

alertsRouter.post("/:alertId/view", zValidator("param", z.object({ alertId: z.string() })), async c => {
  // No-op for now - could log user activity in the future
  return c.body(null, 204);
});

alertsRouter.post("/:alertId/share/email", zValidator("param", z.object({ alertId: z.string() })), async c => {
  const { orgIds } = c.get("claims");
  const user = c.get("user");
  const { alertId } = c.req.valid("param");

  try {
    const existing = await getAlertById(alertId);
    if (!existing) {
      return c.json({ errorMessage: "Alert not found" }, 404);
    }
    if (!(await canVmsAccessSites([existing.siteId], user.userId, orgIds))) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    await pushToExportQueue(process.env.DA_REDIS_ALERT_EMAIL_EXPORT_QUEUE ?? "alert_email_export", "email", alertId);
    // Fire-and-forget: a history-log failure must not fail the already-queued export.
    logAlertExportQueued(existing, "email", user.userId, user.username).catch((err: unknown) => {
      logger.warn("Failed to log email export to alert history", err);
    });
    void logVmsUserActivity(
      {
        actionType: ActionType.AlertEmailExport,
        byUserId: user.userId,
        byUsername: user.username,
        orgId: existing.orgId,
        siteId: existing.siteId,
        siteName: existing.siteName,
        sensorId: existing.sensorId,
        sensorIdStr: existing.sensorIdStr,
        sensorHumanName: existing.sensorHumanName,
        activityDetail: { alertId },
      },
      logger,
    );
    return c.json({ queued: true });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to queue alert for email export" }, 500);
  }
});

alertsRouter.post("/:alertId/share/telegram", zValidator("param", z.object({ alertId: z.string() })), async c => {
  const { orgIds } = c.get("claims");
  const user = c.get("user");
  const { alertId } = c.req.valid("param");

  try {
    const existing = await getAlertById(alertId);
    if (!existing) {
      return c.json({ errorMessage: "Alert not found" }, 404);
    }
    if (!(await canVmsAccessSites([existing.siteId], user.userId, orgIds))) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    await pushToExportQueue(process.env.DA_REDIS_ALERT_TELEGRAM_EXPORT_QUEUE ?? "alert_telegram_export", "telegram", alertId);
    logAlertExportQueued(existing, "telegram", user.userId, user.username).catch((err: unknown) => {
      logger.warn("Failed to log telegram export to alert history", err);
    });

    void logVmsUserActivity(
      {
        actionType: ActionType.AlertTelegramExport,
        byUserId: user.userId,
        byUsername: user.username,
        orgId: existing.orgId,
        siteId: existing.siteId,
        siteName: existing.siteName,
        sensorId: existing.sensorId,
        sensorIdStr: existing.sensorIdStr,
        sensorHumanName: existing.sensorHumanName,
        activityDetail: { alertId },
      },
      logger,
    );
    return c.json({ queued: true });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to queue alert for telegram export" }, 500);
  }
});

alertsRouter.post("/:alertId/escalate-to-aura", zValidator("param", z.object({ alertId: z.string() })), async c => {
  const { orgIds, roles } = c.get("claims");
  const user = c.get("user");
  const { alertId } = c.req.valid("param");

  try {
    if (!hasWebRole(roles, UserRole.WebAuraAlertEscalations)) {
      return c.json({ errorMessage: "Forbidden: web_aura_alert_escalations role required" }, 403);
    }

    const existing = await getAlertById(alertId);
    if (!existing) {
      return c.json({ errorMessage: "Alert not found" }, 404);
    }
    if (!(await canVmsAccessSites([existing.siteId], user.userId, orgIds))) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const auraClient = await getAuraClient(existing.siteId);
    const callout = await auraClient.createCallout();
    try {
      await updateAlertAuraCallout(
        existing.id,
        existing.index,
        // Persist the initial status too, else the poller re-detects NULL -> "created" and duplicates the log entry.
        { auraCalloutTag: String(callout.id), auraCalloutStatus: callout.status },
        {
          username: user.username,
          userId: user.userId,
          content: auraStatusReviewLog(String(callout.id), AuraCalloutStatus.Created),
          reviewStatus: existing.reviewStatus,
        },
      );
    } catch (err) {
      // createCallout has already succeeded at this point, so whatever failed here was only local
      // persistence: A 500 would falsely report the dispatch as failed, and a retry would create a
      // second live callout. Log and return the created callout instead.
      logger.error(`persisting AURA callout #${callout.id} failed for alert ${alertId}`, err);
    }
    return c.json({ calloutTag: String(callout.id), calloutStatus: callout.status });
  } catch (err) {
    if (err instanceof AuraApiError) {
      logger.error(`AURA escalation failed: ${err.message}`, { status: err.status, body: err.body });
      return c.json({ errorMessage: err.message, auraStatus: err.status, auraBody: err.body }, 500);
    }
    logger.error(err);
    const message = err instanceof Error ? err.message : "Failed to escalate to AURA";
    return c.json({ errorMessage: message }, 500);
  }
});

export default alertsRouter;
