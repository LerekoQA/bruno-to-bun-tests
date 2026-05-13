import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getSiteSopBySiteId, getVmsSites } from "../../db/queries/sites";
import { canVmsAccessSites } from "../../guards/vmsAccess";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { logger as baseLogger } from "../../util/logger";
import { zQueryId } from "../../util/zodHelpers";

const logger = baseLogger.child({ label: "VMS-SITES" });

const sitesRouter = new Hono<{ Variables: VmsValidatedVariables }>();

sitesRouter.get("/", async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");

  try {
    const sites = await getVmsSites(userId, orgIds);
    return c.json({ sites });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch sites" }, 500);
  }
});

sitesRouter.get("/health", async c => {
  return c.json({ siteHealth: [] });
});

// Get the Standard Operating Procedure (SOP) for a specific site.
// SOP is stored in the site's `meta` JSONB column under the `sop` key.
sitesRouter.get("/:siteId/sop", zValidator("param", z.object({ siteId: zQueryId })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { siteId } = c.req.valid("param");

  try {
    const hasAccess = await canVmsAccessSites([siteId], userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const site = await getSiteSopBySiteId(siteId);
    if (!site) {
      return c.json({ errorMessage: "Site not found" }, 404);
    }
    return c.json(site);
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch site SOP" }, 500);
  }
});

sitesRouter.put("/:siteId/mute", async c => {
  return c.json({ muted: false });
});

sitesRouter.put("/:siteId/unmute", async c => {
  return c.json({ muted: false });
});

export default sitesRouter;
