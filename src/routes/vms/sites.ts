import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getAccountKeyholders } from "../../db/queries/accountKeyholders";
import { getSensorById, updateSiteSensorsMuteUntil } from "../../db/queries/sensors";
import { createSiteNote, getSiteNotes } from "../../db/queries/siteNotes";
import { getSiteDetails, getSiteMetaBySiteId, getVmsSites } from "../../db/queries/sites";
import { siteNoteCreateDtoSchema } from "../../db/schemas/siteNotes";
import { authorizeMute, authorizeUnmute } from "../../guards/muteRole";
import { canVmsAccessSites } from "../../guards/vmsAccess";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import type { ModelId } from "../../models/common/modelId";
import { ServerEventType } from "../../models/realtime/event.model";
import { type BroadcastEvent, broadcast } from "../../realtime/broadcast";
import { siteTopic } from "../../realtime/topics";
import { logger as baseLogger } from "../../util/logger";
import { extractSiteSop } from "../../util/sop";
import { zQueryId } from "../../util/zodHelpers";

const logger = baseLogger.child({ label: "VMS-SITES" });

const siteMuteEvent = (siteId: ModelId, userId: ModelId, muteUntil: Date | null): BroadcastEvent => ({
  type: ServerEventType.SiteMute,
  topic: siteTopic(siteId),
  siteId,
  muted: muteUntil != null,
  ...(muteUntil && { muteExpiry: muteUntil.getTime() }),
  userId,
});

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

sitesRouter.get("/:siteId/details", zValidator("param", z.object({ siteId: zQueryId })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { siteId } = c.req.valid("param");

  try {
    const hasAccess = await canVmsAccessSites([siteId], userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const site = await getSiteDetails(siteId, logger);

    if (!site) {
      return c.json({ errorMessage: "Site not found" }, 404);
    }

    return c.json(site);
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch site details" }, 500);
  }
});

sitesRouter.get("/:siteId/notes", zValidator("param", z.object({ siteId: zQueryId })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { siteId } = c.req.valid("param");

  try {
    const hasAccess = await canVmsAccessSites([siteId], userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const notes = await getSiteNotes(siteId);
    return c.json({ notes });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch site notes" }, 500);
  }
});

sitesRouter.post(
  "/:siteId/notes",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", siteNoteCreateDtoSchema.strict()),
  async c => {
    const { userId } = c.get("user");
    const { orgIds } = c.get("claims");
    const { siteId } = c.req.valid("param");
    const { text, sensorId } = c.req.valid("json");

    try {
      const hasAccess = await canVmsAccessSites([siteId], userId, orgIds);
      if (!hasAccess) {
        logger.warn(`Forbidden site note creation siteId=${siteId} userId=${userId}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      if (sensorId != null) {
        const sensor = await getSensorById(sensorId);
        if (!sensor) {
          return c.json({ errorMessage: "Sensor not found" }, 404);
        }
        if (sensor.siteId !== siteId) {
          return c.json({ errorMessage: "Sensor does not belong to this site" }, 400);
        }
      }

      const note = await createSiteNote({ siteId, sensorId, userId, text });
      logger.info(`Added site note siteId=${siteId} sensorId=${sensorId} userId=${userId}`);
      return c.json(note, 201);
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to add site note" }, 500);
    }
  },
);

sitesRouter.get("/:siteId/account-keyholders", zValidator("param", z.object({ siteId: zQueryId })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { siteId } = c.req.valid("param");

  try {
    const hasAccess = await canVmsAccessSites([siteId], userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const accountKeyholders = await getAccountKeyholders(siteId);
    return c.json({ accountKeyholders });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch key account holders" }, 500);
  }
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
      broadcast(siteMuteEvent(siteId, userId, muteUntil));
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
    broadcast(siteMuteEvent(siteId, userId, null));
    return c.json({ muted: false, sensorsAffected: updated.length });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to unmute site" }, 500);
  }
});

export default sitesRouter;
