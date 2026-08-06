import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getSensorByEntityId, updateSensorExclusionZones } from "@/db/queries/sensors";
import { getJobCardById, getJobCardForAction, listJobCards, updateJobCardStatus } from "@/db/queries/timescale/jobCard";
import { getUserById } from "@/db/queries/user";
import { logEditSensorActivity, logJobCardActionActivity } from "@/elastic/userActivity";
import { canAccessOrg } from "@/guards/orgAccess";
import { checkPermissions } from "@/middleware/checkPermissions";
import type { ValidatedVariables } from "@/middleware/decodeUser";
import { MOCK_JOB_CARD_LIST } from "@/mock/sceneIqJobCards";
import { Permissions, Resource } from "@/models/user/permissions";
import { getAlertImageBytes } from "@/s3";
import { buildJobCardPdf } from "@/sceneiq/pdf";
import { addLogContext, logger as baseLogger } from "@/util/logger";
import { zQueryValidator } from "@/util/zodHelpers";

import {
  JobCardActionRequestSchema,
  type JobCardActionResponse,
  JobCardListQuerySchema,
  JobCardStatus,
  SCENEIQ_MOCK_DEFAULT,
  type Zone,
  ZoneCategory,
  ZoneType,
} from "../models/jobCardList";

const logger = baseLogger.child({ label: "SCENEIQ-ROUTER" });
const jobCardsRouter = new Hono<{ Variables: ValidatedVariables }>();

jobCardsRouter.get("/", zQueryValidator(JobCardListQuerySchema), checkPermissions([Resource.JobCard, Permissions.Read]), async c => {
  const { orgId, mock } = c.req.valid("query");
  addLogContext(c, { orgId });

  try {
    const orgAccess = await canAccessOrg(orgId, c);
    if (!orgAccess) {
      logger.warn(`Forbidden access to job cards orgId=${orgId}`);
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    // FE-dev toggle: ?mock=true (or env DA_SCENEIQ_MOCK_DATA) returns a static list so the
    // endpoint stays usable while the timescale DB is unreachable. Default: real data.
    if (mock ?? SCENEIQ_MOCK_DEFAULT) {
      return c.json(MOCK_JOB_CARD_LIST);
    }

    // Real data: job_card (timescale) with identity resolved from the main DB, filtered by org.
    return c.json(await listJobCards(orgId));
  } catch (err) {
    logger.error(`Failed to list job cards orgId=${orgId}:`, err);
    return c.json({ errorMessage: "Failed to list job cards" }, 500);
  }
});

jobCardsRouter.get(
  "/:id/pdf",
  zValidator("param", z.object({ id: z.string() })),
  checkPermissions([Resource.JobCard, Permissions.Read]),
  async c => {
    const { id } = c.req.valid("param");

    try {
      const result = await getJobCardById(id);
      if (!result) {
        return c.json({ errorMessage: "Job card not found" }, 404);
      }
      const { card, orgId, s3Key, s3Bucket } = result;
      addLogContext(c, { orgId });

      const orgAccess = await canAccessOrg(orgId, c);
      if (!orgAccess) {
        logger.warn(`Forbidden PDF access to job card ${id}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const imageBytes = s3Key && s3Bucket ? await getAlertImageBytes(s3Key, s3Bucket) : null;
      const pdf = await buildJobCardPdf(card, imageBytes);

      return new Response(pdf, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="job-card-${id}.pdf"`,
        },
      });
    } catch (err) {
      logger.error(`Failed to generate job card PDF ${id}:`, err);
      return c.json({ errorMessage: "Failed to generate job card PDF" }, 500);
    }
  },
);

// All actions write job_card.status directly - the team has confirmed this
// pipeline-owned Timescale hypertable is safe to update from here (see updateJobCardStatus).
jobCardsRouter.post(
  "/:id/action",
  zValidator("param", z.object({ id: z.string() })),
  zValidator("json", JobCardActionRequestSchema),
  checkPermissions([Resource.JobCard, Permissions.Update]),
  async c => {
    const { id } = c.req.valid("param");
    const action = c.req.valid("json");
    const { userId, username, entryOrgId } = c.var.user;

    try {
      const card = await getJobCardForAction(id);
      if (!card) {
        return c.json({ errorMessage: "Job card not found" }, 404);
      }
      addLogContext(c, { orgId: card.orgId });

      const orgAccess = await canAccessOrg(card.orgId, c);
      if (!orgAccess) {
        logger.warn(`Forbidden action access to job card ${id}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      let status: JobCardStatus;
      let auditAction: string;
      let unpauseAt: Date | null = null;
      let notes: string | null = null;
      let appliedZones: Zone[] | null = null;
      const activityDetail: { jobCardId: string; action: string; note?: string; unpauseAt?: string; rejectReasons?: string[] } = {
        jobCardId: card.id,
        action: "",
        note: action.note,
      };

      switch (action.action) {
        case "apply": {
          if (card.polygons.length === 0) {
            return c.json({ errorMessage: "Job card has no proposed zone changes to apply" }, 400);
          }

          const sensor = await getSensorByEntityId(card.entityId);
          if (!sensor) {
            return c.json({ errorMessage: "Sensor not found for job card" }, 404);
          }

          // Alert zones are read-only display data sourced from sensor.advancedAlertZones, not
          // something this endpoint persists - drop them even if the FE echoes them back. Both
          // AI-suggested and existing-on-sensor zones are exclude-type and get persisted.
          const exclusionZoneInputs = action.zones.filter(zone => zone.zoneType === ZoneType.Exclude);
          // sensor.config has no concept of a zone id (encodeExclusionZones only stores points),
          // so there's nothing to assign/preserve here - only the points matter.
          const exclusionZones = exclusionZoneInputs.map(zone => ({ points: zone.polygonNodes }));

          await updateSensorExclusionZones(sensor.id, exclusionZones);

          // So the read view can show what was actually applied instead of the stale suggestion.
          appliedZones = exclusionZoneInputs.map((zone, index) => ({
            id: zone.id ?? `applied-${index}`,
            zoneType: ZoneType.Exclude,
            category: ZoneCategory.Exclusion,
            label: zone.label,
            polygonNodes: zone.polygonNodes,
          }));

          await logEditSensorActivity(
            {
              sensorId: sensor.id,
              siteId: sensor.siteId,
              orgId: card.orgId,
              byUserId: userId,
              byUsername: username,
              byEntryOrgId: entryOrgId,
              activityDetail: {
                motionExclusionZones: exclusionZones,
                jobCardId: card.id,
              },
            },
            logger,
          );

          status = JobCardStatus.Done;
          auditAction = "applied";
          break;
        }
        case "pause": {
          status = JobCardStatus.Paused;
          auditAction = "paused";
          unpauseAt = new Date(action.unpauseAt);
          notes = action.note ?? null;
          activityDetail.unpauseAt = action.unpauseAt;
          break;
        }
        case "reject": {
          status = JobCardStatus.Rejected;
          auditAction = "rejected";
          notes = action.note ?? null;
          activityDetail.rejectReasons = action.reasons;
          break;
        }
        case "resolve": {
          status = JobCardStatus.Done;
          auditAction = "resolved";
          notes = action.note ?? null;
          break;
        }
      }
      activityDetail.action = auditAction;

      const updated = await updateJobCardStatus(card.id, status, unpauseAt, notes, appliedZones);
      if (!updated) {
        logger.warn("updateJobCardStatus: no Timescale job_card row for id; status write skipped", { jobCardId: card.id });
        return c.json({ errorMessage: "Job card no longer exists" }, 404);
      }

      await logJobCardActionActivity(
        { byUserId: userId, byUsername: username, byEntryOrgId: entryOrgId, orgId: card.orgId, activityDetail },
        logger,
      );

      const actor = await getUserById(userId);
      const response: JobCardActionResponse = {
        card: { id: card.id, status, cardType: card.type },
        auditEntry: {
          timestamp: new Date().toISOString(),
          actor: { name: actor ? `${actor.firstName} ${actor.lastName}` : username, email: actor?.email ?? null },
          action: auditAction,
          note: action.note ?? null,
          reasons: action.action === "reject" ? action.reasons : null,
        },
      };
      return c.json(response);
    } catch (err) {
      logger.error(`Failed to action job card ${id}:`, err);
      return c.json({ errorMessage: "Failed to action job card" }, 500);
    }
  },
);

export default jobCardsRouter;
