import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getAlertById, searchAlerts, updateAlertImproveAccuracyFlag, updateAlertStatus } from "../../elastic/alert";
import { getVideoByAlertId } from "../../elastic/video";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { ReviewStatus } from "../../models/elastic/event";
import { getAlertImageUrl, getAlertVideoUrl } from "../../s3";
import { buildAlertThumbnailUrl } from "../../util/alertThumbnailToken";
import { logger as baseLogger } from "../../util/logger";
import { buildQueryCursor, zQueryArray, zQueryCursor, zQueryId, zQueryNumber, zQueryValidator } from "../../util/zodHelpers";
import { canVmsAccessSites } from "../../guards/vmsAccess";

const logger = baseLogger.child({ label: "VMS-ALERTS" });

const userActionableStatuses = [ReviewStatus.Unreviewed, ReviewStatus.Escalated, ReviewStatus.Resolved, ReviewStatus.Done];
const noteRequiredStatuses: ReadonlyArray<ReviewStatus> = [ReviewStatus.Escalated, ReviewStatus.Resolved];

const StatusUpdateBodySchema = z
  .object({
    status: z.enum(userActionableStatuses),
    note: z.string().trim().min(1).optional(),
  })
  .refine(data => !noteRequiredStatuses.includes(data.status) || !!data.note, {
    message: `note is required when status is one of: ${noteRequiredStatuses.join(", ")}`,
    path: ["note"],
  });

const alertsRouter = new Hono<{ Variables: VmsValidatedVariables }>();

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
      if (filters.siteIds?.length && !(await canVmsAccessSites(filters.siteIds, userId, orgIds))) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const { alerts, totalAlerts, timeTakenMs, nextCursor } = await searchAlerts(orgIds, filters, { cursor, limit });
      logger.debug(`Found ${alerts.length} alerts in ${timeTakenMs}ms`);

      const alertsWithUrls = await Promise.all(
        alerts.map(async ({ filePath, vaFilename, vfFilename, s3Bucket, ...rest }) => ({
          ...rest,
          thumbnailUrl: await buildAlertThumbnailUrl(filePath, vaFilename, s3Bucket),
          imageUrl: getAlertImageUrl(filePath, vaFilename, s3Bucket),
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

    const video = await getVideoByAlertId(alertId, { gte: alert.created });

    const { filePath, vaFilename, vfFilename, s3Bucket, ...rest } = alert;
    return c.json({
      ...rest,
      imageUrl: getAlertImageUrl(filePath, vaFilename, s3Bucket),
      videoUrl: getAlertVideoUrl(filePath, s3Bucket, video?.videoFilename),
      videoWidth: video?.videoWidth,
      videoHeight: video?.videoHeight,
    });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to get alert" }, 500);
  }
});

alertsRouter.put(
  "/:alertId/status",
  zValidator("param", z.object({ alertId: z.string() })),
  zValidator("json", StatusUpdateBodySchema),
  async c => {
    const { orgIds } = c.get("claims");
    const user = c.get("user");
    const { alertId } = c.req.valid("param");
    const { status, note } = c.req.valid("json");

    try {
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
      alertIds: z.array(z.string()).min(1),
      status: z.string(),
      note: z.string().optional(),
    }),
  ),
  async c => {
    // TODO: We will implement this later
    // const user = c.get("user");
    // const { alertIds, status, note } = c.req.valid("json");

    return c.json({ errorMessage: "This functionality is not currently supported" }, 501);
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

      await updateAlertImproveAccuracyFlag(existing.id, existing.index, flagged, user.userId, user.username, reason);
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

export default alertsRouter;
