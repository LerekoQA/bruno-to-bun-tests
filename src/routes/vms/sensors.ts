import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getSensorListBySiteIds, updateSensorMuteUntil } from "../../db/queries/sensors";
import { canVmsAccessSensor, canVmsAccessSites } from "../../guards/vmsAccess";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { logger as baseLogger } from "../../util/logger";
import { zQueryArray, zQueryId, zQueryValidator } from "../../util/zodHelpers";

const logger = baseLogger.child({ label: "VMS-SENSORS" });

const sensorsRouter = new Hono<{ Variables: VmsValidatedVariables }>();

sensorsRouter.get("/", zQueryValidator(z.object({ siteIds: zQueryArray(zQueryId) })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { siteIds } = c.req.valid("query");

  try {
    const hasAccess = await canVmsAccessSites(siteIds, userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const sensors = await getSensorListBySiteIds(siteIds);
    return c.json({ sensors });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch sensors" }, 500);
  }
});

sensorsRouter.put(
  "/:sensorId/mute",
  zValidator("param", z.object({ sensorId: z.coerce.number().int().positive() })),
  zValidator("json", z.object({ duration: z.number().int().positive() })),
  async c => {
    const { userId } = c.get("user");
    const { orgIds } = c.get("claims");
    const { sensorId } = c.req.valid("param");
    const { duration } = c.req.valid("json");

    try {
      const hasAccess = await canVmsAccessSensor(sensorId, userId, orgIds);
      if (!hasAccess) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const muteUntil = new Date(Date.now() + duration * 1000);
      const updated = await updateSensorMuteUntil(sensorId, muteUntil);
      if (!updated) {
        return c.json({ errorMessage: "Sensor not found" }, 404);
      }
      return c.json({ muted: true, muteExpiry: muteUntil.toISOString() });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to mute sensor" }, 500);
    }
  },
);

sensorsRouter.put("/:sensorId/unmute", zValidator("param", z.object({ sensorId: z.coerce.number().int().positive() })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { sensorId } = c.req.valid("param");

  try {
    const hasAccess = await canVmsAccessSensor(sensorId, userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const updated = await updateSensorMuteUntil(sensorId, null);
    if (!updated) {
      return c.json({ errorMessage: "Sensor not found" }, 404);
    }
    return c.json({ muted: false });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to unmute sensor" }, 500);
  }
});

export default sensorsRouter;
