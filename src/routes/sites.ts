import { z } from "@hono/zod-openapi";
import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { Hono } from "hono";

import { db } from "../db";
import {
  createAccountKeyholder,
  deleteAccountKeyholder,
  getAccountKeyholderById,
  getAccountKeyholders,
  reorderAccountKeyholder,
  updateAccountKeyholder,
} from "../db/queries/accountKeyholders";
import { getSiteDetails, updateSiteAlertIq, updateSiteDetails } from "../db/queries/sites";
import {
  accountKeyholderCreateDtoSchema,
  accountKeyholderReorderDtoSchema,
  accountKeyholderUpdateDtoSchema,
} from "../db/schemas/accountKeyholders";
import { orgs } from "../db/schemas/orgs";
import { siteDetailsUpdateDtoSchema, sites } from "../db/schemas/sites";
import { wireguard } from "../db/schemas/wireguard";
import { logAccountKeyholderActionActivity, logEditSiteActivity } from "../elastic/userActivity";
import { canAccessSite } from "../guards/siteAccess";
import { getInternalApiClient } from "../internalApi/client";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { AccountKeyholderActivityAction, EditSiteActivityField } from "../models/elastic/userActivity";
import { internalApiLoginResponseSchema } from "../models/internalApi/schema";
import { Permissions, Resource } from "../models/user/permissions";
import { cameraLoginResponseSchema } from "../models/wireguard/schema";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { zQueryId } from "../util/zodHelpers";
import { getWireguardClient } from "../wireguard/client";

const logger = baseLogger.child({ label: "SITE-ROUTER" });
const sitesRouter = new Hono<{ Variables: ValidatedVariables }>();

// Group + name context for activity log entries; the FE derives its "group" column from orgId/orgName.
async function getSiteOrgContext(siteId: number) {
  const [site] = await db
    .select({ siteName: sites.name, orgId: sites.orgId, orgName: orgs.name })
    .from(sites)
    .leftJoin(orgs, eq(sites.orgId, orgs.id))
    .where(eq(sites.id, siteId));
  return { siteName: site?.siteName, orgId: site?.orgId, orgName: site?.orgName ?? undefined };
}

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

      const accountKeyholder = await createAccountKeyholder({ ...data, siteId });
      logger.info(`Created key account holder id=${accountKeyholder?.id} siteId=${siteId}`);
      const siteOrgContext = await getSiteOrgContext(siteId);
      await logAccountKeyholderActionActivity(
        {
          siteId,
          ...siteOrgContext,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { accountKeyholderId: accountKeyholder?.id, action: AccountKeyholderActivityAction.Create, data },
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

      const accountKeyholder = await updateAccountKeyholder(accountKeyholderId, data);
      logger.info(`Updated key account holder id=${accountKeyholderId} siteId=${siteId}`);
      const siteOrgContext = await getSiteOrgContext(siteId);
      await logAccountKeyholderActionActivity(
        {
          siteId,
          ...siteOrgContext,
          byUserId: userId,
          byUsername: username,
          byEntryOrgId: entryOrgId,
          activityDetail: { accountKeyholderId, action: AccountKeyholderActivityAction.Update, data },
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

const cameraLoginSchema = z.object({
  ip: z.ipv4(),
  brand: z.string(),
  username: z.string(),
  password: z.string(),
  // RTSP path to DESCRIBE (direct sites only); some cameras drop DESCRIBE on "/"
  path: z.string().optional(),
});

async function isWireguardSite(siteId: number) {
  const [row] = await db.select({ id: wireguard.id }).from(wireguard).where(eq(wireguard.siteId, siteId));
  return !!row;
}

sitesRouter.post(
  "/:siteId/login",
  zValidator("param", z.object({ siteId: zQueryId })),
  zValidator("json", cameraLoginSchema),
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
        return c.json({ ok: body.success, error: body.reason || undefined });
      }

      const client = getInternalApiClient();
      if (!client) {
        return c.json({ errorMessage: "Internal API is not configured" }, 501);
      }
      const res = await client.cameraLogin(payload);
      if (!res.ok) {
        logger.error("Internal API cameraLogin failed", { siteId, status: res.status, body: await res.text() });
        return c.json({ errorMessage: "Camera login failed" }, 502);
      }
      const body = internalApiLoginResponseSchema.parse(await res.json());
      return c.json({ ok: body.ok, error: body.error || undefined });
    } catch (error) {
      logger.error(error);
      return c.json({ errorMessage: "Internal Server Error" }, 500);
    }
  },
);

export default sitesRouter;
