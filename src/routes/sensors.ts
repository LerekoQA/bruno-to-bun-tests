import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import {
  getSensorById,
  getSensorListBySiteIds,
  getSensorTalkbackState,
  setSensorTalkbackEnabled,
  updateSensorExclusionZones,
} from "../db/queries/sensors";
import { getSiteOrgId } from "../db/queries/sites";
import { logEditSensorActivity } from "../elastic/userActivity";
import { canAccessSite, canAccessSites } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { UpdateExclusionZonesBodySchema } from "../models/sensorExclusionZones";
import { UpdateTalkbackBodySchema } from "../models/sensorTalkback";
import { Permissions, Resource } from "../models/user/permissions";
import { fetchSensorStream } from "../streaming/client";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { zQueryArray, zQueryBool, zQueryId, zQueryValidator } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "SENSOR-ROUTER" });
const sensorRouter = new Hono<{ Variables: ValidatedVariables }>();

sensorRouter.get(
  "/",
  zQueryValidator(z.object({ siteIds: zQueryArray(zQueryId), includeHealth: zQueryBool.optional() })),
  checkPermissions([Resource.Sensor, Permissions.Read]),
  async c => {
    const { siteIds, includeHealth } = c.req.valid("query");

    const siteAccess = await canAccessSites(siteIds, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      const sensorList = await getSensorListBySiteIds(siteIds, includeHealth ?? false);
      return c.json(sensorList);
    } catch (error) {
      logger.error(error);
      return c.json({ errorMessage: "Internal Server Error" }, 500);
    }
  },
);

sensorRouter.put(
  "/:sensorId/exclusion-zones",
  zValidator("param", z.object({ sensorId: zQueryId })),
  zValidator("json", UpdateExclusionZonesBodySchema),
  checkPermissions([Resource.Sensor, Permissions.Update]),
  async c => {
    const { sensorId } = c.req.valid("param");
    const { zones } = c.req.valid("json");
    const { userId, username, entryOrgId } = c.var.user;

    const sensor = await getSensorById(sensorId);
    if (!sensor) {
      return c.json({ errorMessage: "Sensor not found" }, 404);
    }
    addLogContext(c, { siteId: sensor.siteId });

    const siteAccess = await canAccessSite(sensor.siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      const updated = await updateSensorExclusionZones(sensorId, zones);
      const orgId = await getSiteOrgId(sensor.siteId);
      await logEditSensorActivity(
        {
          sensorId,
          orgId,
          siteId: sensor.siteId,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { motionExclusionZones: zones },
        },
        logger,
      );
      return c.json(updated);
    } catch (error) {
      logger.error(error);
      return c.json({ errorMessage: "Internal Server Error" }, 500);
    }
  },
);

sensorRouter.put(
  "/:sensorId/talkback",
  zValidator("param", z.object({ sensorId: zQueryId })),
  zValidator("json", UpdateTalkbackBodySchema),
  checkPermissions([Resource.Sensor, Permissions.Update]),
  async c => {
    const { sensorId } = c.req.valid("param");
    const { enabled } = c.req.valid("json");
    const { userId, username, entryOrgId } = c.var.user;

    const sensor = await getSensorTalkbackState(sensorId);
    if (!sensor) {
      return c.json({ errorMessage: "Sensor not found" }, 404);
    }
    addLogContext(c, { siteId: sensor.siteId });

    const siteAccess = await canAccessSite(sensor.siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    // Enabling a camera that advertises no backchannel would leave operators a
    // talkback button that can never connect.
    if (enabled && !sensor.talkbackCapable) {
      return c.json({ errorMessage: "Camera does not advertise an audio backchannel" }, 422);
    }

    try {
      const updated = await setSensorTalkbackEnabled(sensorId, enabled);
      const orgId = await getSiteOrgId(sensor.siteId);
      await logEditSensorActivity(
        {
          sensorId,
          orgId,
          siteId: sensor.siteId,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { talkbackEnabled: enabled },
        },
        logger,
      );
      return c.json(updated);
    } catch (error) {
      logger.error(error);
      return c.json({ errorMessage: "Internal Server Error" }, 500);
    }
  },
);

sensorRouter.get(
  "/:sensorId/stream",
  zValidator("param", z.object({ sensorId: zQueryId })),
  checkPermissions([Resource.Sensor, Permissions.Update]),
  async c => {
    const { sensorId } = c.req.valid("param");

    const sensor = await getSensorById(sensorId);
    if (!sensor) {
      return c.json({ errorMessage: "Sensor not found" }, 404);
    }
    addLogContext(c, { siteId: sensor.siteId });

    const siteAccess = await canAccessSite(sensor.siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      const stream = await fetchSensorStream(sensor);
      if (!stream.ok) {
        return c.json({ errorMessage: stream.message }, stream.status);
      }
      return c.json({ hlsUrl: stream.hlsUrl, token: stream.token });
    } catch (error) {
      logger.error(error);
      return c.json({ errorMessage: "Internal Server Error" }, 500);
    }
  },
);

export default sensorRouter;
