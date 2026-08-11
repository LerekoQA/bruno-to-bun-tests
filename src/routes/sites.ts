import { z } from "@hono/zod-openapi";
import { zValidator } from "@hono/zod-validator";
import { db } from "db";
import {
  AccountKeyholderSecretField,
  accountKeyholderCreateDtoSchema,
  accountKeyholderReorderDtoSchema,
  accountKeyholderUpdateDtoSchema,
} from "db/schemas/accountKeyholders";
import { nxSiteLogin } from "db/schemas/nxSiteLogin";
import { siteDetailsUpdateDtoSchema } from "db/schemas/sites";
import { Hono } from "hono";
import type { ValidatedVariables } from "middleware/decodeUser";
import { internalApiLoginResponseSchema } from "models/internalApi/schema";
import { Permissions, Resource } from "models/user/permissions";
import { UserRole } from "models/user/userRole.enum";
import {
  cameraLoginRequestSchema,
  cameraLoginResponseSchema,
  cameraRtspDescribeResponseSchema,
  rtspTargetSchema,
} from "models/wireguard/schema";
import { mintNxRefreshToken } from "nx/client";
import { encryptNxSecret } from "nx/secrets";
import { encryptIncomingSecrets, handleAccountKeyholderReveal } from "sites/utils";
import { addLogContext, logger as baseLogger } from "util/logger";
import { zQueryId } from "util/zodHelpers";
import { getWireguardClient } from "wireguard/client";

import {
  createAccountKeyholder,
  deleteAccountKeyholder,
  getAccountKeyholderById,
  getAccountKeyholders,
  reorderAccountKeyholder,
  updateAccountKeyholder,
} from "../db/queries/accountKeyholders";
import { getSiteDetails, getSiteOrgContext, updateSiteAlertIq, updateSiteDetails } from "../db/queries/sites";
import { isWireguardSite } from "../db/queries/wireguard";
import { logAccountKeyholderActionActivity, logEditSiteActivity } from "../elastic/userActivity";
import { canAccessSite } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import { RtspCapabilitiesSchema } from "../models/camera/rtspCapabilities";
import { AccountKeyholderActivityAction, EditSiteActivityField } from "../models/elastic/userActivity";
import { getInternalApiClient } from "internalApi/client";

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
        logger.warn(`Site not found siteId=${siteId}`);
        return c.json({ errorMessage: "Site not found" }, 404);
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
    const { userId, username, entryOrgId } = c.var.user;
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
        return c.json({ errorMessage: "Site could not be updated" }, 404);
      }

      logger.info(`Updated site details siteId=${siteId}`);
      const siteOrgContext = await getSiteOrgContext(siteId);
      await logEditSiteActivity(
        {
          siteId,
          ...siteOrgContext,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { field: EditSiteActivityField.Details, data },
        },
        logger,
      );

      return c.json(updated);
    } catch (err) {
      logger.error(`Failed to update site details siteId=${siteId}:`, err);
      return c.json({ errorMessage: "Failed to update site details" }, 500);
    }
  },
);

sitesRouter.put(
  "/:siteId/alert-iq",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", z.object({ enabled: z.boolean() }).strict()),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    const { enabled } = c.req.valid("json");
    const { userId, username, entryOrgId } = c.var.user;
    addLogContext(c, { siteId });

    try {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        logger.warn(`Forbidden update to alert IQ siteId=${siteId}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const updated = await updateSiteAlertIq(siteId, enabled);
      if (!updated) {
        logger.warn(`Site not found siteId=${siteId}`);
        return c.json({ errorMessage: "Site not found" }, 404);
      }

      logger.info(`Updated alert IQ enabled=${enabled} siteId=${siteId}`);
      const siteOrgContext = await getSiteOrgContext(siteId);
      await logEditSiteActivity(
        {
          siteId,
          ...siteOrgContext,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { field: EditSiteActivityField.AlertIq, data: { enabled } },
        },
        logger,
      );

      return c.json(updated);
    } catch (err) {
      logger.error(`Failed to update alert IQ siteId=${siteId}:`, err);
      return c.json({ errorMessage: "Failed to update alert IQ" }, 500);
    }
  },
);

sitesRouter.get(
  "/:siteId/account-keyholders",
  zValidator("param", z.object({ siteId: zQueryId })),
  checkPermissions([Resource.Site, Permissions.Read]),
  async c => {
    const { siteId } = c.req.valid("param");
    addLogContext(c, { siteId });

    try {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        logger.warn(`Forbidden access to key account holders siteId=${siteId}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const accountKeyholders = await getAccountKeyholders(siteId);
      return c.json({ accountKeyholders });
    } catch (err) {
      logger.error(`Failed to fetch key account holders siteId=${siteId}:`, err);
      return c.json({ errorMessage: "Failed to fetch key account holders" }, 500);
    }
  },
);

sitesRouter.post(
  "/:siteId/account-keyholders",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", accountKeyholderCreateDtoSchema.strict()),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    const data = c.req.valid("json");
    const { userId, username, entryOrgId } = c.var.user;
    addLogContext(c, { siteId });

    try {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        logger.warn(`Forbidden key account holder creation siteId=${siteId}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const encrypted = await encryptIncomingSecrets(data);
      const accountKeyholder = await createAccountKeyholder({ ...encrypted, siteId });
      logger.info(`Created key account holder id=${accountKeyholder?.id} siteId=${siteId}`);
      const siteOrgContext = await getSiteOrgContext(siteId);
      const { passcode: _loggedPasscode, duressPasscode: _loggedDuressPasscode, ...loggedData } = data;
      await logAccountKeyholderActionActivity(
        {
          siteId,
          ...siteOrgContext,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { accountKeyholderId: accountKeyholder?.id, action: AccountKeyholderActivityAction.Create, data: loggedData },
        },
        logger,
      );
      return c.json(accountKeyholder, 201);
    } catch (err) {
      logger.error(`Failed to create key account holder siteId=${siteId}:`, err);
      return c.json({ errorMessage: "Failed to create key account holder" }, 500);
    }
  },
);

sitesRouter.put(
  "/:siteId/account-keyholders/reorder",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", accountKeyholderReorderDtoSchema.strict()),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    const { sourceId, targetId } = c.req.valid("json");
    const { userId, username, entryOrgId } = c.var.user;
    addLogContext(c, { siteId });

    try {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        logger.warn(`Forbidden key account holder reorder siteId=${siteId}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const [source, target] = await Promise.all([getAccountKeyholderById(sourceId), getAccountKeyholderById(targetId)]);
      if (!source || !target) {
        return c.json({ errorMessage: "Key account holder not found" }, 404);
      }
      if (source.siteId !== siteId || target.siteId !== siteId) {
        logger.warn(`Key account holder does not belong to this site siteId=${siteId} sourceId=${sourceId} targetId=${targetId}`);
        return c.json({ errorMessage: "Key account holder does not belong to this site" }, 400);
      }

      const accountKeyholders = await reorderAccountKeyholder(siteId, sourceId, targetId);
      logger.info(`Reordered key account holders siteId=${siteId} sourceId=${sourceId} targetId=${targetId}`);
      const siteOrgContext = await getSiteOrgContext(siteId);
      await logAccountKeyholderActionActivity(
        {
          siteId,
          ...siteOrgContext,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { action: AccountKeyholderActivityAction.Reorder, data: { sourceId, targetId } },
        },
        logger,
      );
      return c.json({ accountKeyholders });
    } catch (err) {
      logger.error(`Failed to reorder key account holders siteId=${siteId}:`, err);
      return c.json({ errorMessage: "Failed to reorder key account holders" }, 500);
    }
  },
);

sitesRouter.put(
  "/:siteId/account-keyholders/:accountKeyholderId",
  zValidator("param", z.object({ siteId: zQueryId, accountKeyholderId: zQueryId })),
  zValidator("json", accountKeyholderUpdateDtoSchema.strict()),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId, accountKeyholderId } = c.req.valid("param");
    const data = c.req.valid("json");
    const { userId, username, entryOrgId } = c.var.user;
    addLogContext(c, { siteId, accountKeyholderId });

    try {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        logger.warn(`Forbidden key account holder update siteId=${siteId} accountKeyholderId=${accountKeyholderId}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const existing = await getAccountKeyholderById(accountKeyholderId);
      if (!existing) {
        return c.json({ errorMessage: "Key account holder not found" }, 404);
      }
      if (existing.siteId !== siteId) {
        logger.warn(`Key account holder does not belong to this site siteId=${siteId} accountKeyholderId=${accountKeyholderId}`);
        return c.json({ errorMessage: "Key account holder does not belong to this site" }, 400);
      }

      const encrypted = await encryptIncomingSecrets(data);
      const accountKeyholder = await updateAccountKeyholder(accountKeyholderId, encrypted);
      logger.info(`Updated key account holder id=${accountKeyholderId} siteId=${siteId}`);
      const siteOrgContext = await getSiteOrgContext(siteId);
      const { passcode: _loggedPasscode, duressPasscode: _loggedDuressPasscode, ...loggedData } = data;
      await logAccountKeyholderActionActivity(
        {
          siteId,
          ...siteOrgContext,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { accountKeyholderId, action: AccountKeyholderActivityAction.Update, data: loggedData },
        },
        logger,
      );
      return c.json(accountKeyholder);
    } catch (err) {
      logger.error(`Failed to update key account holder siteId=${siteId} accountKeyholderId=${accountKeyholderId}:`, err);
      return c.json({ errorMessage: "Failed to update key account holder" }, 500);
    }
  },
);

sitesRouter.delete(
  "/:siteId/account-keyholders/:accountKeyholderId",
  zValidator("param", z.object({ siteId: zQueryId, accountKeyholderId: zQueryId })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId, accountKeyholderId } = c.req.valid("param");
    const { userId, username, entryOrgId } = c.var.user;
    addLogContext(c, { siteId, accountKeyholderId });

    try {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        logger.warn(`Forbidden key account holder deletion siteId=${siteId} accountKeyholderId=${accountKeyholderId}`);
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const existing = await getAccountKeyholderById(accountKeyholderId);
      if (!existing) {
        return c.json({ errorMessage: "Key account holder not found" }, 404);
      }
      if (existing.siteId !== siteId) {
        logger.warn(`Key account holder does not belong to this site siteId=${siteId} accountKeyholderId=${accountKeyholderId}`);
        return c.json({ errorMessage: "Key account holder does not belong to this site" }, 400);
      }

      await deleteAccountKeyholder(accountKeyholderId);
      logger.info(`Deleted key account holder id=${accountKeyholderId} siteId=${siteId}`);
      const siteOrgContext = await getSiteOrgContext(siteId);
      await logAccountKeyholderActionActivity(
        {
          siteId,
          ...siteOrgContext,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { accountKeyholderId, action: AccountKeyholderActivityAction.Delete },
        },
        logger,
      );
      return c.body(null, 204);
    } catch (err) {
      logger.error(`Failed to delete key account holder siteId=${siteId} accountKeyholderId=${accountKeyholderId}:`, err);
      return c.json({ errorMessage: "Failed to delete key account holder" }, 500);
    }
  },
);

sitesRouter.post(
  "/:siteId/account-keyholders/:accountKeyholderId/passcode/reveal",
  zValidator("param", z.object({ siteId: zQueryId, accountKeyholderId: zQueryId })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId, accountKeyholderId } = c.req.valid("param");
    return handleAccountKeyholderReveal(c, siteId, accountKeyholderId, AccountKeyholderSecretField.Passcode, logger);
  },
);

sitesRouter.post(
  "/:siteId/account-keyholders/:accountKeyholderId/duress-passcode/reveal",
  zValidator("param", z.object({ siteId: zQueryId, accountKeyholderId: zQueryId })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId, accountKeyholderId } = c.req.valid("param");
    return handleAccountKeyholderReveal(c, siteId, accountKeyholderId, AccountKeyholderSecretField.DuressPasscode, logger);
  },
);

// Capability drift must not fail the credential result it rides along with, but it must
// not vanish either — the producer lives in another repo and renames fields.
function parseCapabilities(raw: unknown, source: string) {
  // JSON null is "probe ran, nothing to report", same as an absent key — not drift worth warning about.
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const parsed = RtspCapabilitiesSchema.safeParse(raw);
  if (!parsed.success) {
    logger.warn(`${source} returned unparseable capabilities: ${parsed.error.message}`);
  }
  return parsed.data;
}

// WireGuard's camera login is HTTP digest, which never speaks RTSP, so RTSP needs
// a second call. Never throws — callers decide whether a failure matters.
async function describeWireguardCamera(
  client: NonNullable<ReturnType<typeof getWireguardClient>>,
  siteId: number,
  { ip, username, password, path, rtspPort }: z.infer<typeof rtspTargetSchema>,
) {
  try {
    const res = await client.rtspDescribe(siteId, { ip, username, password, path, port: rtspPort });
    if (!res.ok) {
      logger.warn(`WireGuard rtspDescribe returned ${res.status} for site ${siteId}`);
      return { ok: false, error: `WireGuard server returned ${res.status}` };
    }
    const body = cameraRtspDescribeResponseSchema.parse(await res.json());
    return {
      ok: body.ok,
      error: body.error,
      capabilities: parseCapabilities(body.capabilities, `WireGuard rtspDescribe for site ${siteId}`),
    };
  } catch (error) {
    logger.warn(`WireGuard rtspDescribe failed for site ${siteId}: ${error}`);
    return { ok: false, error: "RTSP describe failed" };
  }
}

sitesRouter.post(
  "/:siteId/login",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", cameraLoginRequestSchema),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    const payload = c.req.valid("json");
    addLogContext(c, { siteId });

    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      if (await isWireguardSite(siteId)) {
        const client = getWireguardClient();
        if (!client) {
          return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
        }
        const res = await client.cameraLogin(siteId, payload);
        if (!res.ok) {
          logger.error("WireGuard cameraLogin failed", { siteId, status: res.status, body: await res.text() });
          return c.json({ errorMessage: "Camera login failed" }, 502);
        }
        const body = cameraLoginResponseSchema.parse(await res.json());
        // Only on success: RTSP would reject the same credentials, costing a 10s timeout for nothing.
        const capabilities = body.success ? (await describeWireguardCamera(client, siteId, payload)).capabilities : undefined;
        return c.json({ ok: body.success, error: body.reason || undefined, capabilities });
      }

      const client = getInternalApiClient();
      if (!client) {
        return c.json({ errorMessage: "Internal API is not configured" }, 501);
      }
      // rtsp/login-check IS the DESCRIBE, so the RTSP port belongs on it.
      const { rtspPort, ...loginPayload } = payload;
      const res = await client.cameraLogin({ ...loginPayload, port: rtspPort });
      if (!res.ok) {
        logger.error("Internal API cameraLogin failed", { siteId, status: res.status, body: await res.text() });
        return c.json({ errorMessage: "Camera login failed" }, 502);
      }
      const body = internalApiLoginResponseSchema.parse(await res.json());
      const capabilities = parseCapabilities(body.capabilities, "Internal API cameraLogin");
      return c.json({ ok: body.ok, error: body.error || undefined, capabilities });
    } catch (error) {
      logger.error(error);
      return c.json({ errorMessage: "Internal Server Error" }, 500);
    }
  },
);

// RTSP on its own: a camera can stream fine while its HTTP API is disabled, on another
// port, or on different credentials, so streaming/talkback must be testable without it.
sitesRouter.post(
  "/:siteId/rtsp-check",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", rtspTargetSchema),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    const payload = c.req.valid("json");
    addLogContext(c, { siteId });

    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      if (await isWireguardSite(siteId)) {
        const client = getWireguardClient();
        if (!client) {
          return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
        }
        const { ok, error, capabilities } = await describeWireguardCamera(client, siteId, payload);
        return c.json({ ok, error: error || undefined, capabilities });
      }

      const client = getInternalApiClient();
      if (!client) {
        return c.json({ errorMessage: "Internal API is not configured" }, 501);
      }
      const { rtspPort, ...target } = payload;
      const res = await client.cameraLogin({ ...target, port: rtspPort });
      if (!res.ok) {
        logger.error("Internal API rtsp-check failed", { siteId, status: res.status, body: await res.text() });
        return c.json({ errorMessage: "RTSP check failed" }, 502);
      }
      const body = internalApiLoginResponseSchema.parse(await res.json());
      const capabilities = parseCapabilities(body.capabilities, "Internal API rtsp-check");
      return c.json({ ok: body.ok, error: body.error || undefined, capabilities });
    } catch (error) {
      logger.error(error);
      return c.json({ errorMessage: "Internal Server Error" }, 500);
    }
  },
);

// username/password for a refresh token, which is the only credential we persist
// third-party passwords must not be stored, and the streaming server re-mints
// access tokens from the refresh token on demand.
sitesRouter.post(
  "/:siteId/nx-cloud-token",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", z.object({ username: z.string().min(1), password: z.string().min(1), cloudSystemId: z.uuid() })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    const { username, password, cloudSystemId } = c.req.valid("json");
    const { userId, username: byUsername, entryOrgId } = c.var.user;
    addLogContext(c, { siteId });

    if (!c.var.claims.roles.includes(UserRole.SysAdmin) || !(await canAccessSite(siteId, c))) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      const mint = await mintNxRefreshToken(username, password, cloudSystemId);
      if (!mint.ok) {
        return c.json({ errorMessage: mint.message }, mint.status);
      }

      const refreshToken = await encryptNxSecret(mint.refreshToken);
      const tokenLastRefreshed = new Date();

      await db
        .insert(nxSiteLogin)
        .values({ siteId, cloudSystemId, refreshToken, tokenLastRefreshed })
        .onConflictDoUpdate({
          target: nxSiteLogin.siteId,
          set: { cloudSystemId, refreshToken, tokenLastRefreshed, lastUpdated: tokenLastRefreshed },
        });

      const siteOrgContext = await getSiteOrgContext(siteId);
      await logEditSiteActivity(
        {
          siteId,
          ...siteOrgContext,
          byUserId: userId,
          byUsername,
          byEntryOrgId: entryOrgId,
          activityDetail: { field: EditSiteActivityField.NxCloudCredential, data: { cloudSystemId } },
        },
        logger,
      );

      return c.json({ ok: true, tokenLastRefreshed });
    } catch (error) {
      logger.error(`Nx cloud onboarding failed for site ${siteId}: ${error}`);
      return c.json({ errorMessage: "Internal Server Error" }, 500);
    }
  },
);

export default sitesRouter;
