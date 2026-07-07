import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getJobCardForApply, listJobCards } from "../../db/queries/timescale/jobCard";
import { decodeExclusionZones, getSensorByEntityId, updateSensorExclusionZones } from "../../db/queries/sensors";
import { logEditSensorActivity } from "../../elastic/userActivity";
import { canAccessOrg } from "../../guards/orgAccess";
import { checkPermissions } from "../../middleware/checkPermissions";
import type { ValidatedVariables } from "../../middleware/decodeUser";
import { Permissions, Resource } from "../../models/user/permissions";
import { addLogContext, logger as baseLogger } from "../../util/logger";
import { zQueryValidator } from "../../util/zodHelpers";
import { MOCK_JOB_CARD_LIST } from "../../mock/sceneIqJobCards";
import { JobCardListQuerySchema, SCENEIQ_MOCK_DEFAULT } from "../models/jobCardList";

const logger = baseLogger.child({ label: "SCENEIQ-ROUTER" });
const jobCardsRouter = new Hono<{ Variables: ValidatedVariables }>();

// Phase 1 is read-only: one request returns the full flat job card incl. polygons.
// Operator write endpoints (status / audit / zone-save) are next phase.
jobCardsRouter.get("/", zQueryValidator(JobCardListQuerySchema), checkPermissions([Resource.Event, Permissions.Read]), async c => {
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

// Merges the job card's polygons onto the sensor's existing exclusion zones. Pause/ignore need
// the not-yet-built operator-state overlay table; apply doesn't, since it only touches sensor.config.
jobCardsRouter.post(
  "/:id/apply",
  zValidator("param", z.object({ id: z.string() })),
  checkPermissions([Resource.Event, Permissions.Update]),
  async c => {
    const { id } = c.req.valid("param");
    const { userId, username, entryOrgId } = c.var.user;

    try {
      const card = await getJobCardForApply(id);
      if (!card) {
        return c.json({ errorMessage: "Job card not found" }, 404);
      }
      addLogContext(c, { orgId: card.orgId });

      const orgAccess = await canAccessOrg(card.orgId, c);
      if (!orgAccess) {
        logger.warn(`Forbidden apply access to job card ${id}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      if (card.polygons.length === 0) {
        return c.json({ errorMessage: "Job card has no proposed zone changes to apply" }, 400);
      }

      const sensor = await getSensorByEntityId(card.entityId);
      if (!sensor) {
        return c.json({ errorMessage: "Sensor not found for job card" }, 404);
      }

      const mergedZones = [...decodeExclusionZones(sensor.config), ...card.polygons];
      await updateSensorExclusionZones(sensor.id, mergedZones);
      await logEditSensorActivity(
        {
          sensorId: sensor.id,
          siteId: sensor.siteId,
          orgId: card.orgId,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { motionExclusionZones: mergedZones, jobCardId: card.id },
        },
        logger,
      );

      return c.json({ applied: true });
    } catch (err) {
      logger.error(`Failed to apply job card ${id}:`, err);
      return c.json({ errorMessage: "Failed to apply job card" }, 500);
    }
  },
);

export default jobCardsRouter;
