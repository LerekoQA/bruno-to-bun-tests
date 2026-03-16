import { Hono } from "hono";

import { getVmsSites } from "../../db/queries/sites";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { logger as baseLogger } from "../../util/logger";

const logger = baseLogger.child({ label: "VMS-SITES" });

const sitesRouter = new Hono<{ Variables: VmsValidatedVariables }>();

sitesRouter.get("/", async c => {
  const { orgIds } = c.get("claims");

  try {
    const sites = await getVmsSites(orgIds);
    return c.json({ sites });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch sites" }, 500);
  }
});

sitesRouter.get("/health", async c => {
  return c.json({ siteHealth: [] });
});

sitesRouter.put("/:siteId/mute", async c => {
  return c.json({ muted: false });
});

sitesRouter.put("/:siteId/unmute", async c => {
  return c.json({ muted: false });
});

export default sitesRouter;
