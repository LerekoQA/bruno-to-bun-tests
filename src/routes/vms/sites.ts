import { zValidator } from "@hono/zod-validator";
import { type Context, Hono } from "hono";
import { z } from "zod";

import { getAccountKeyholders } from "@/db/queries/accountKeyholders";
import { getSensorById, updateSiteSensorsMuteUntil } from "@/db/queries/sensors";
import { createSiteNote, getSiteNotes } from "@/db/queries/siteNotes";
import { getSiteDetails, getSiteMetaBySiteId, getVmsSites } from "@/db/queries/sites";
import { getSiteHealthBySiteIds } from "@/db/queries/timescale/siteHealth";
import { AccountKeyholderSecretField } from "@/db/schemas/accountKeyholders";
import { siteNoteCreateDtoSchema } from "@/db/schemas/siteNotes";
import { escalateUnreviewedSiteAlerts } from "@/elastic/alert";
import { logBulkUpdateAlertsActivity, logVmsUserActivity } from "@/elastic/userActivity";
import { authorizeMute, authorizeUnmute } from "@/guards/muteRole";
import { canVmsAccessSites } from "@/guards/vmsAccess";
import { hasWebRole } from "@/guards/webRole";
import type { VmsValidatedVariables } from "@/middleware/decodeVmsUser";
import type { ModelId } from "@/models/common/modelId";
import { ReviewStatus } from "@/models/elastic/event";
import { ActionType } from "@/models/elastic/userActivity";
import { ServerEventType } from "@/models/realtime/event.model";
import { SensorHealthStatus } from "@/models/sensorHealth";
import { UserRole } from "@/models/user/userRole.enum";
import { type BroadcastEvent, broadcast } from "@/realtime/broadcast";
import { siteTopic } from "@/realtime/topics";
import { revealAccountKeyholderSecret } from "@/sites/utils";
import { clearAutoEscalateFlag, getAutoEscalatedUntil, setAutoEscalateFlag } from "@/util/autoEscalate";
import { positiveEnv } from "@/util/config";
import { logger as baseLogger } from "@/util/logger";
import { getMuteEventData } from "@/util/realtime";
import { extractSiteSop } from "@/util/sop";
import { ONE_DAY } from "@/util/time";
import { zQueryBool, zQueryId, zQueryValidator } from "@/util/zodHelpers";

const logger = baseLogger.child({ label: "VMS-SITES" });

const autoEscalateWindowSeconds = positiveEnv("DA_AUTO_ESCALATE_WINDOW", ONE_DAY);

const siteAutoEscalateEvent = (siteId: ModelId, userId: ModelId, expiresAt: Date | null): BroadcastEvent => ({
  type: ServerEventType.SiteAutoEscalate,
  topic: siteTopic(siteId),
  siteId,
  autoEscalated: expiresAt != null,
  ...(expiresAt && { expiresAt: expiresAt.getTime() }),
  userId,
});

const AUTO_ESCALATE_NOTE = "site auto-escalate";

// Role + site-access gate for the auto-escalate endpoints; returns a 403 message, or null when allowed.
const authorizeAutoEscalate = async (roles: string[], siteId: ModelId, userId: ModelId, orgIds: ModelId[]): Promise<string | null> => {
  if (!hasWebRole(roles, UserRole.WebBulkActions)) {
    return "Forbidden: web_bulk_actions role required";
  }
  if (!hasWebRole(roles, UserRole.WebAlertEscalations)) {
    return "Forbidden: web_alert_escalations role required";
  }
  if (!(await canVmsAccessSites([siteId], userId, orgIds))) {
    return "Forbidden";
  }
  return null;
};

// A Timescale read failure degrades to `unknown` for every site rather than failing the list.
const fetchSiteHealthOrDefault = async (siteIds: ModelId[]): Promise<Map<ModelId, SensorHealthStatus>> => {
  try {
    return await getSiteHealthBySiteIds(siteIds);
  } catch (error) {
    logger.error("Failed to fetch site health; defaulting all sites to unknown", error);
    return new Map();
  }
};

const sitesRouter = new Hono<{ Variables: VmsValidatedVariables }>();

sitesRouter.get("/", zQueryValidator(z.object({ includeHealth: zQueryBool.optional() })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { includeHealth } = c.req.valid("query");

  try {
    const sites = await getVmsSites(userId, orgIds);
    const siteIds = sites.map(s => s.siteId);
    const [autoEscalated, healthBySite] = await Promise.all([
      getAutoEscalatedUntil(siteIds),
      includeHealth ? fetchSiteHealthOrDefault(siteIds) : null,
    ]);

    return c.json({
      sites: sites.map(s => ({
        ...s,
        autoEscalatedUntil: autoEscalated.get(s.siteId) ?? null,
        ...(healthBySite && { health: healthBySite.get(s.siteId) ?? SensorHealthStatus.Unknown }),
      })),
    });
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

async function handleVmsAccountKeyholderReveal(
  c: Context<{ Variables: VmsValidatedVariables }>,
  siteId: ModelId,
  accountKeyholderId: ModelId,
  field: AccountKeyholderSecretField,
) {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");

  const hasAccess = await canVmsAccessSites([siteId], userId, orgIds);
  if (!hasAccess) {
    return c.json({ errorMessage: "Forbidden" }, 403);
  }

  // TODO: BAC-490: log VMS action once we have a separate audit logs for it
  return revealAccountKeyholderSecret(c, siteId, accountKeyholderId, field, undefined, logger);
}

sitesRouter.post(
  "/:siteId/account-keyholders/:accountKeyholderId/passcode/reveal",
  zValidator("param", z.object({ siteId: zQueryId, accountKeyholderId: zQueryId })),
  async c => {
    const { siteId, accountKeyholderId } = c.req.valid("param");
    return handleVmsAccountKeyholderReveal(c, siteId, accountKeyholderId, AccountKeyholderSecretField.Passcode);
  },
);

sitesRouter.post(
  "/:siteId/account-keyholders/:accountKeyholderId/duress-passcode/reveal",
  zValidator("param", z.object({ siteId: zQueryId, accountKeyholderId: zQueryId })),
  async c => {
    const { siteId, accountKeyholderId } = c.req.valid("param");
    return handleVmsAccountKeyholderReveal(c, siteId, accountKeyholderId, AccountKeyholderSecretField.DuressPasscode);
  },
);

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

function logSiteMuteActivity(
  affected: { id: ModelId; sensorIdStr: string; humanName: string }[],
  siteId: ModelId,
  byUserId: number,
  byUsername: string,
  muteUntil: Date | null,
  reason?: string,
) {
  for (const sensor of affected) {
    void logVmsUserActivity(
      {
        actionType: muteUntil ? ActionType.Mute : ActionType.Unmute,
        byUserId,
        byUsername,
        sensorId: sensor.id,
        sensorIdStr: sensor.sensorIdStr,
        sensorHumanName: sensor.humanName,
        siteId,
        activityDetail: muteUntil ? { muteUntil: muteUntil.toISOString(), reason } : {},
      },
      logger,
    );
  }
}

sitesRouter.put(
  "/:siteId/mute",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", z.object({ duration: z.number().int().positive(), reason: z.string().optional() })),
  async c => {
    const { userId, username } = c.get("user");
    const { orgIds } = c.get("claims");
    const { siteId } = c.req.valid("param");
    const { duration, reason } = c.req.valid("json");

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
      const updated = await updateSiteSensorsMuteUntil(siteId, muteUntil, reason);
      broadcast(getMuteEventData(siteId, userId, muteUntil, undefined, reason));
      logSiteMuteActivity(updated, siteId, userId, username, muteUntil, reason);
      return c.json({ muted: true, muteExpiry: muteUntil.toISOString(), sensorsAffected: updated.length });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to mute site" }, 500);
    }
  },
);

sitesRouter.put("/:siteId/unmute", zValidator("param", z.object({ siteId: zQueryId })), async c => {
  const { userId, username } = c.get("user");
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
    broadcast(getMuteEventData(siteId, userId, null));
    logSiteMuteActivity(updated, siteId, userId, username, null);
    return c.json({ muted: false, sensorsAffected: updated.length });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to unmute site" }, 500);
  }
});

sitesRouter.post("/:siteId/auto-escalate", zValidator("param", z.object({ siteId: zQueryId })), async c => {
  const { userId, username } = c.get("user");
  const { orgIds, roles } = c.get("claims");
  const { siteId } = c.req.valid("param");

  try {
    const authError = await authorizeAutoEscalate(roles, siteId, userId, orgIds);
    if (authError) {
      return c.json({ errorMessage: authError }, 403);
    }

    // Flag first so alerts arriving during the batch are auto-escalated by the pipeline.
    const expiresAt = await setAutoEscalateFlag(siteId);
    const { escalated, failed } = await escalateUnreviewedSiteAlerts(
      siteId,
      autoEscalateWindowSeconds,
      userId,
      username,
      AUTO_ESCALATE_NOTE,
    );
    if (failed > 0) {
      logger.warn(`auto-escalate: ${failed} alerts failed to escalate for site ${siteId}`);
    }

    void logBulkUpdateAlertsActivity(
      {
        byUserId: userId,
        byUsername: username,
        activityDetail: {
          status: ReviewStatus.EscalateAll,
          note: AUTO_ESCALATE_NOTE,
          alertCount: escalated + failed,
          siteIds: [siteId],
          succeeded: escalated,
          failed,
        },
      },
      logger,
    );

    broadcast(siteAutoEscalateEvent(siteId, userId, expiresAt));
    logger.info(`auto-escalate enabled siteId=${siteId} userId=${userId} escalated=${escalated}`);
    return c.json({ autoEscalated: true, expiresAt: expiresAt.toISOString(), escalatedCount: escalated });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to enable auto-escalate" }, 500);
  }
});

sitesRouter.delete("/:siteId/auto-escalate", zValidator("param", z.object({ siteId: zQueryId })), async c => {
  const { userId } = c.get("user");
  const { orgIds, roles } = c.get("claims");
  const { siteId } = c.req.valid("param");

  try {
    const authError = await authorizeAutoEscalate(roles, siteId, userId, orgIds);
    if (authError) {
      return c.json({ errorMessage: authError }, 403);
    }

    await clearAutoEscalateFlag(siteId);
    broadcast(siteAutoEscalateEvent(siteId, userId, null));
    logger.info(`auto-escalate disabled siteId=${siteId} userId=${userId}`);
    return c.json({ autoEscalated: false });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to disable auto-escalate" }, 500);
  }
});

export default sitesRouter;
