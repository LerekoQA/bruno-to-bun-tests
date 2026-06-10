import { z } from "@hono/zod-openapi";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";

import { getSiteDetails, updateSiteDetails } from "../db/queries/sites";
import { siteDetailsUpdateDtoSchema } from "../db/schemas/sites";
import { canAccessSite } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { Permissions, Resource } from "../models/user/permissions";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "SITE-ROUTER" });
const sitesRouter = new Hono<{ Variables: ValidatedVariables }>();

sitesRouter.get(
  "/:siteId/details",
  zValidator("param", z.object({ siteId: zQueryId })),
  checkPermissions([Resource.Site, Permissions.Read]),
  async c => {
    const { siteId } = c.req.valid("param");
    addLogContext(c, { siteId });

    try {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        logger.warn(`Forbidden access to site details siteId=${siteId}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const site = await getSiteDetails(siteId, logger);
      if (!site) {
        logger.warn(`Site could not be updated siteId=${siteId}`);
        c.json({ errorMessage: "Site could not be updated" }, 404);
      }

      return c.json(site);
    } catch (err) {
      logger.error(`Failed to fetch site details siteId=${siteId}:`, err);
      return c.json({ errorMessage: "Failed to fetch site details" }, 500);
    }
  },
);

sitesRouter.put(
  "/:siteId/details",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", siteDetailsUpdateDtoSchema.strict()),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    const data = c.req.valid("json");
    addLogContext(c, { siteId });

    try {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        logger.warn(`Forbidden update to site details siteId=${siteId}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const updated = await updateSiteDetails(siteId, data, logger);
      if (!updated) {
        logger.warn(`Site could not be updated siteId=${siteId}`);
        c.json({ errorMessage: "Site could not be updated" }, 404);
      }

      logger.info(`Updated site details siteId=${siteId}`);

      return c.json(updated);
    } catch (err) {
      logger.error(`Failed to update site details siteId=${siteId}:`, err);
      return c.json({ errorMessage: "Failed to update site details" }, 500);
    }
  },
);

export default sitesRouter;
