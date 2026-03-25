import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";

import { db } from "../db";
import { sites } from "../db/schemas/sites";
import { canAccessSite } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";
import { zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "MIKROTIK-ROUTER" });
const mikrotikRouter = new Hono<{ Variables: ValidatedVariables }>();

const mikrotikSchema = z.object({
  ip: z.string(),
  username: z.string(),
  password: z.string(),
  port: z.number().optional(),
});

const siteIdParamSchema = z.object({ siteId: zQueryId });

mikrotikRouter.get("/:siteId", zValidator("param", siteIdParamSchema), checkPermissions([Resource.Site, Permissions.Read]), async c => {
  const { siteId } = c.req.valid("param");
  const siteAccess = await canAccessSite(siteId, c);
  if (!siteAccess) {
    return c.json({ errorMessage: "Forbidden" }, 403);
  }

  const [site] = await db.select({ meta: sites.meta }).from(sites).where(eq(sites.id, siteId));

  if (!site) {
    return c.json({ errorMessage: "Site not found" }, 404);
  }

  const mikrotikJson = (site.meta as Record<string, unknown>)?.mikrotik;

  if (!mikrotikJson) {
    return c.json({ errorMessage: "Missing router config" }, 404);
  }

  const { data, success, error } = mikrotikSchema.safeParse(mikrotikJson);
  if (!success) {
    logger.warn(`Error parsing mikrotik config for site ${siteId}: ${error.message}`);
    return c.json({ errorMessage: "Internal server error" }, 500);
  }
  return c.json({ mikrotik: data });
});

mikrotikRouter.put(
  "/:siteId",
  zValidator("param", siteIdParamSchema),
  zValidator("json", mikrotikSchema),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const mikrotikData = c.req.valid("json");

    const [site] = await db.select({ meta: sites.meta }).from(sites).where(eq(sites.id, siteId));

    if (!site) {
      return c.json({ errorMessage: "Site not found" }, 404);
    }

    const updatedMeta = { ...(site.meta as Record<string, unknown>), mikrotik: mikrotikData };

    try {
      await db.update(sites).set({ meta: updatedMeta }).where(eq(sites.id, siteId));
      return c.json({ mikrotik: mikrotikData });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

export default mikrotikRouter;
