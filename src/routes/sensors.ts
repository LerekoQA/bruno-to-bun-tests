import { Hono } from "hono";
import { z } from "zod";
import { getSensorListBySiteIds } from "../db/queries/sensors";
import { canAccessSites } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";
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

export default sensorRouter;
