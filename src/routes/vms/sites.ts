import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { updateSiteSensorsMuteUntil } from "../../db/queries/sensors";
import { getSiteMetaBySiteId, getVmsSites } from "../../db/queries/sites";
import { authorizeMute, authorizeUnmute } from "../../guards/muteRole";
import { canVmsAccessSites } from "../../guards/vmsAccess";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { logger as baseLogger } from "../../util/logger";
import { extractSiteSop } from "../../util/sop";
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

sitesRouter.get("/:siteId/sop", zValidator("param", z.object({ siteId: zQueryId })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { siteId } = c.req.valid("param");

  try {
    const hasAccess = await canVmsAccessSites([siteId], userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const siteSop = await getSiteMetaBySiteId(siteId);

    if (!siteSop) {
      return c.json({ errorMessage: "Site SOP not found" }, 404);
    }

    const sopArray = extractSiteSop((siteSop.meta as Record<string, unknown>) || {});
    return c.json({ sop: sopArray, updatedAt: siteSop.updatedAt });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch site SOP" }, 500);
  }
});

sitesRouter.put(
  "/:siteId/mute",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", z.object({ duration: z.number().int().positive() })),
  async c => {
    const { userId } = c.get("user");
    const { orgIds } = c.get("claims");
    const { siteId } = c.req.valid("param");
    const { duration } = c.req.valid("json");

    try {
      const hasAccess = await canVmsAccessSites([siteId], userId, orgIds);
      if (!hasAccess) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const auth = await authorizeMute(userId, duration);
      if (!auth.allowed) {
        const errorMessage = auth.reason === "duration_exceeds_role" ? "Mute duration exceeds your role limit" : "Forbidden";
        return c.json({ errorMessage }, 403);
      }

      const muteUntil = new Date(Date.now() + duration * 1000);
      const updated = await updateSiteSensorsMuteUntil(siteId, muteUntil);
      return c.json({ muted: true, muteExpiry: muteUntil.toISOString(), sensorsAffected: updated.length });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to mute site" }, 500);
    }
  },
);

sitesRouter.put("/:siteId/unmute", zValidator("param", z.object({ siteId: zQueryId })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { siteId } = c.req.valid("param");

  try {
    const hasAccess = await canVmsAccessSites([siteId], userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    if (!(await authorizeUnmute(userId))) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const updated = await updateSiteSensorsMuteUntil(siteId, null);
    return c.json({ muted: false, sensorsAffected: updated.length });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to unmute site" }, 500);
  }
});

export default sitesRouter;
