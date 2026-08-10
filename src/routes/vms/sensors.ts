import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getSensorById, getSensorListBySiteIds, updateSensorMuteUntil } from "@/db/queries/sensors";
import { getSiteMetaBySiteId } from "@/db/queries/sites";
import { logVmsUserActivity } from "@/elastic/userActivity";
import { authorizeMute, authorizeUnmute } from "@/guards/muteRole";
import { canVmsAccessSensor, canVmsAccessSites } from "@/guards/vmsAccess";
import type { VmsValidatedVariables } from "@/middleware/decodeVmsUser";
import { ActionType } from "@/models/elastic/userActivity";
import { broadcast } from "@/realtime/broadcast";
import { logger as baseLogger } from "@/util/logger";
import { getMuteEventData } from "@/util/realtime";
import { extractSensorSop } from "@/util/sop";
import { zQueryArray, zQueryBool, zQueryId, zQueryValidator } from "@/util/zodHelpers";

const logger = baseLogger.child({ label: "VMS-SENSORS" });

const sensorsRouter = new Hono<{ Variables: VmsValidatedVariables }>();

sensorsRouter.get("/", zQueryValidator(z.object({ siteIds: zQueryArray(zQueryId), includeHealth: zQueryBool.optional() })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { siteIds, includeHealth } = c.req.valid("query");

  try {
    const hasAccess = await canVmsAccessSites(siteIds, userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const sensors = await getSensorListBySiteIds(siteIds, includeHealth ?? false);
    return c.json({ sensors });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch sensors" }, 500);
  }
});

sensorsRouter.get("/:sensorId/sop", zValidator("param", z.object({ sensorId: zQueryId })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { sensorId } = c.req.valid("param");

  try {
    const hasAccess = await canVmsAccessSensor(sensorId, userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const sensor = await getSensorById(sensorId);

    if (!sensor) {
      return c.json({ errorMessage: "Sensor not found" }, 404);
    }

    const siteSop = await getSiteMetaBySiteId(sensor.siteId);

    if (!siteSop) {
      return c.json({ errorMessage: "Sensor SOP not found" }, 404);
    }

    const sensorSop = extractSensorSop((siteSop.meta as Record<string, unknown>) ?? {}, sensor.sensorIdStr);

    return c.json({ sop: sensorSop, updatedAt: siteSop.updatedAt });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch sensor SOP" }, 500);
  }
});

sensorsRouter.put(
  "/:sensorId/mute",
  zValidator("param", z.object({ sensorId: z.coerce.number().int().positive() })),
  zValidator("json", z.object({ duration: z.number().int().positive(), reason: z.string().optional() })),
  async c => {
    const { userId, username } = c.get("user");
    const { orgIds } = c.get("claims");
    const { sensorId } = c.req.valid("param");
    const { duration, reason } = c.req.valid("json");

    try {
      const hasAccess = await canVmsAccessSensor(sensorId, userId, orgIds);
      if (!hasAccess) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const auth = await authorizeMute(userId, duration);
      if (!auth.allowed) {
        const errorMessage = auth.reason === "duration_exceeds_role" ? "Mute duration exceeds your role limit" : "Forbidden";
        return c.json({ errorMessage }, 403);
      }

      const muteUntil = new Date(Date.now() + duration * 1000);
      const updated = await updateSensorMuteUntil(sensorId, muteUntil, reason);
      if (!updated) {
        return c.json({ errorMessage: "Sensor not found" }, 404);
      }
      broadcast(getMuteEventData(updated.siteId, userId, muteUntil, sensorId, reason));
      void logVmsUserActivity(
        {
          actionType: ActionType.Mute,
          byUserId: userId,
          byUsername: username,
          sensorId,
          sensorIdStr: updated.sensorIdStr,
          sensorHumanName: updated.humanName,
          siteId: updated.siteId,
          activityDetail: { muteUntil: muteUntil.toISOString(), reason },
        },
        logger,
      );
      return c.json({ muted: true, muteExpiry: muteUntil.toISOString() });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to mute sensor" }, 500);
    }
  },
);

sensorsRouter.put("/:sensorId/unmute", zValidator("param", z.object({ sensorId: z.coerce.number().int().positive() })), async c => {
  const { userId, username } = c.get("user");
  const { orgIds } = c.get("claims");
  const { sensorId } = c.req.valid("param");

  try {
    const hasAccess = await canVmsAccessSensor(sensorId, userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    if (!(await authorizeUnmute(userId))) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const updated = await updateSensorMuteUntil(sensorId, null);
    if (!updated) {
      return c.json({ errorMessage: "Sensor not found" }, 404);
    }
    broadcast(getMuteEventData(updated.siteId, userId, null, sensorId));
    void logVmsUserActivity(
      {
        actionType: ActionType.Unmute,
        byUserId: userId,
        byUsername: username,
        sensorId,
        sensorIdStr: updated.sensorIdStr,
        sensorHumanName: updated.humanName,
        siteId: updated.siteId,
        activityDetail: {},
      },
      logger,
    );
    return c.json({ muted: false });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to unmute sensor" }, 500);
  }
});

export default sensorsRouter;
