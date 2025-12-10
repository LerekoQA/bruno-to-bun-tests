import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { getSensorListBySiteIds } from "../db/queries/sensors";
import { canAccessSites } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";
import { zQueryArray, zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "SENSOR-ROUTER" });
const sensorRouter = new Hono<{ Variables: ValidatedVariables }>();

sensorRouter.get(
  "/",
  zValidator("query", z.object({ siteIds: zQueryArray(zQueryId) })),
  checkPermissions([Resource.Org, Permissions.Read]),
  async c => {
    const { siteIds } = c.req.valid("query");

    const siteAccess = await canAccessSites(siteIds, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      const sensorList = await getSensorListBySiteIds(siteIds);
      return c.json(sensorList);
    } catch (error) {
      logger.error(error);
      return c.json({ errorMessage: "Internal Server Error" }, 500);
    }
  },
);

export default sensorRouter;
