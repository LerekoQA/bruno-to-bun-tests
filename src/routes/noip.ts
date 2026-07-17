import { zValidator } from "@hono/zod-validator";
import { count, eq } from "drizzle-orm";
import { Hono } from "hono";
import { SchemaValidationError } from "ky";
import { z } from "zod";

import { db } from "../db";
import { createDynDnsConfig, getActiveHostnameCountSnapshotsBySubOrg } from "../db/queries/dyndnsConfigQueries";
import { getProvisioningEvents, insertProvisioningEvent } from "../db/queries/provisioningEventQueries";
import { getSiteProvisioningInfo } from "../db/queries/sites";
import { getUsageSnapshotBySubOrgIdDateRange } from "../db/queries/usageSnapshotQueries";
import { dynDnsConfig } from "../db/schemas/dyndnsConfiguration";
import { indexUserActivity } from "../elastic";
import { canAccessOrg } from "../guards/orgAccess";
import { ROOT_ORG_ID, updateResourceCheckFlag } from "../guards/shared";
import { canAccessSite } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ActionType } from "../models/elastic/userActivity";
import { Permissions, Resource } from "../models/user/permissions";
import { UserRole } from "../models/user/userRole.enum";
import { ensureZone } from "../noip/helperFunction";
import { NoIpClient } from "../noip/no_ip_client";
import { deriveHostnameFromSiteName } from "../util/deriveHostName";
import { sendDynDnsConfig } from "../util/email";
import { ApiError } from "../util/errors";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { type CompensationAction, rollback } from "../util/rollback";
import { encryptHex } from "../util/secretCrypto";
import { zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "NOIP-ROUTER" });
const noipRouter = new Hono<{ Variables: ValidatedVariables }>();

const ZONE = "dyn.deepalert.ai";

const getClient = () =>
  new NoIpClient(process.env.DA_NOIP_API_KEY ?? "", process.env.DA_NOIP_API_BASE_URL ?? "http://localhost:8080", {
    ddnsUrl: process.env.DA_NOIP_DDNS_URL,
  });

noipRouter.post(
  "/provision",
  checkPermissions([Resource.DynDns, Permissions.Create]),
  zValidator(
    "json",
    z.object({
      siteId: z.number().positive(),
      recipientEmail: z.email(),
    }),
  ),
  async c => {
    const { siteId, recipientEmail } = c.req.valid("json");
    const userId = c.var.user.userId;
    addLogContext(c, { authUserId: userId });
    const client = getClient();
    const compensations: CompensationAction[] = [];

    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ message: "Forbidden" }, 403);
    }

    const siteDetails = await getSiteProvisioningInfo(siteId);
    const site = siteDetails[0];
    if (site == null) {
      logger.error(`Site with ID ${siteId} not found in database`);
      return c.json({ message: "Site not found" }, 404);
    }

    const clientSubOrgId = site.orgTree[2];
    if (!clientSubOrgId) {
      logger.warn(`Could not resolve client sub-org (level-3) for site ${siteId} — provisioning event will not be logged`);
    }

    const zoneCheck = await ensureZone(client, ZONE);
    if (!zoneCheck.ok) {
      return c.json({ message: zoneCheck.message, error: zoneCheck.error }, zoneCheck.status);
    }

    const hostname = deriveHostnameFromSiteName(site.name);
    const fqdn = `${hostname}.${ZONE}`;

    const addHostnameCompensation = () => {
      compensations.push({
        type: "delete_hostname",
        undo: async () => {
          await client.deleteHostname(ZONE, hostname);
          logger.info(`Rolled back hostname for ${fqdn}`);
        },
      });
    };

    try {
      try {
        await client.createHostname(ZONE, hostname, [{ dnsType: "A", ttl: 60, rdata: [{ value: "0.0.0.0" }] }]);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          logger.warn(`RRSet for ${fqdn} already exists, skipping creation`);
          return c.json({ message: `RRSet for ${fqdn} already exists` }, 409);
        }

        if (err instanceof SchemaValidationError) {
          addHostnameCompensation();
        }

        throw err;
      }

      addHostnameCompensation();

      const ddnsKey = await client.createDdnsKey({
        description: `DDNS key for ${fqdn}`,
        targets: [{ name: hostname, zoneName: ZONE }],
      });

      if (!ddnsKey.credentials.password) {
        throw new Error(`No credentials returned when creating DDNS key for ${fqdn}`);
      }

      const { username, password } = ddnsKey.credentials;

      compensations.push({
        type: "delete_ddns_key",
        undo: async () => {
          await client.deleteDdnsKey(username);
          logger.info(`Rolled back DDNS key ${username} for ${fqdn}`);
        },
      });

      const encryptionKey = process.env.DA_ENCRYPTION_KEY;
      if (!encryptionKey) {
        throw new Error("DA_ENCRYPTION_KEY is not set");
      }
      const encryptedPassword = await encryptHex(password, encryptionKey);

      const record = await createDynDnsConfig({
        id: crypto.randomUUID(),
        siteId,
        hostname,
        fqdn,
        ddnsUsername: username,
        ddnsPasswordEnc: encryptedPassword,
        status: "active",
        lastIp: null,
        created: ddnsKey.createdAt ? new Date(ddnsKey.createdAt) : new Date(),
        lastUpdated: ddnsKey.createdAt ? new Date(ddnsKey.createdAt) : new Date(),
      });

      if (clientSubOrgId) {
        insertProvisioningEvent({
          id: crypto.randomUUID(),
          siteId,
          clientSubOrgId,
          hostname,
          fqdn,
          eventType: "provisioned",
          provisionedBy: userId,
          created: new Date(),
        }).catch(err => logger.warn("Failed to insert provisioning event:", err));
      }

      sendDynDnsConfig({
        recipients: [recipientEmail],
        siteName: site.name,
        fqdn: `${hostname}.${ZONE}`,
        ddnsUsername: username,
        ddnsPassword: ddnsKey.credentials.password,
      }).catch(err => logger.warn("Failed to send DynDNS config email:", err));

      {
        const activityDetail = { action: "ddns_provision", fqdn };
        indexUserActivity(
          {
            actionType: ActionType.DdnsProvision,
            byUserId: userId,
            byUsername: c.var.user.username,
            byEntryOrgId: c.var.user.entryOrgId,
            siteId,
            created: new Date().toISOString(),
            strActivityDetail: JSON.stringify(activityDetail),
          },
          activityDetail,
        ).catch(err => logger.warn("Failed to log provisioning activity:", err));
      }

      return c.json({ data: record }, 201);
    } catch (err) {
      logger.error(`Provisioning failed for site ${siteId} (${hostname}):`, err);
      await rollback(compensations, logger);

      if (err instanceof SchemaValidationError) {
        return c.json(
          {
            message: "Invalid response from No-IP API",
            error: err.issues.map(i => i.message).join("; "),
          },
          502,
        );
      }

      return c.json(
        {
          message: "Provisioning failed, all changes have been rolled back",
          error: err instanceof Error ? err.message : "Unknown error",
        },
        500,
      );
    }
  },
);

const zOptionalDate = z.coerce.date().optional();

noipRouter.get(
  "/usage/current",
  checkPermissions([Resource.DynDns, Permissions.Read]),
  zValidator("query", z.object({ clientSubOrgId: zQueryId.optional() })),
  async c => {
    const { clientSubOrgId } = c.req.valid("query");

    if (clientSubOrgId !== undefined) {
      const orgAccess = await canAccessOrg(clientSubOrgId, c);
      if (!orgAccess) {
        return c.json({ message: "Forbidden" }, 403);
      }
    } else {
      // all-orgs overview — restricted to root-org / sys_admin callers
      const isRootOrSys = c.var.user.entryOrgId === ROOT_ORG_ID || c.var.claims.roles.includes(UserRole.SysAdmin);
      if (!isRootOrSys) {
        return c.json({ message: "Forbidden" }, 403);
      }
      updateResourceCheckFlag(c, true);
    }

    const data = await getActiveHostnameCountSnapshotsBySubOrg(clientSubOrgId);

    return c.json({ data });
  },
);

noipRouter.get(
  "/usage/snapshots",
  checkPermissions([Resource.DynDns, Permissions.Read]),
  zValidator(
    "query",
    z.object({
      clientSubOrgId: zQueryId,
      from: zOptionalDate,
      to: zOptionalDate,
    }),
  ),
  async c => {
    const { clientSubOrgId, from, to } = c.req.valid("query");

    const orgAccess = await canAccessOrg(clientSubOrgId, c);
    if (!orgAccess) {
      return c.json({ message: "Forbidden" }, 403);
    }

    const data = await getUsageSnapshotBySubOrgIdDateRange(clientSubOrgId, from ?? new Date(0), to ?? new Date());

    return c.json({ data });
  },
);

noipRouter.get(
  "/usage/events",
  checkPermissions([Resource.DynDns, Permissions.Read]),
  zValidator(
    "query",
    z.object({
      clientSubOrgId: zQueryId,
      siteId: zQueryId.optional(),
      from: zOptionalDate,
      to: zOptionalDate,
    }),
  ),
  async c => {
    const { clientSubOrgId, siteId, from, to } = c.req.valid("query");

    const orgAccess = await canAccessOrg(clientSubOrgId, c);
    if (!orgAccess) {
      return c.json({ message: "Forbidden" }, 403);
    }

    const data = await getProvisioningEvents(clientSubOrgId, siteId, from, to);

    return c.json({ data });
  },
);

noipRouter.get("/usage/account-summary", checkPermissions([Resource.DynDns, Permissions.Read]), async c => {
  // Global plan metric (not org-scoped) — restricted to sys_admin
  if (!c.var.claims.roles.includes(UserRole.SysAdmin)) {
    return c.json({ message: "Forbidden" }, 403);
  }
  updateResourceCheckFlag(c, true);

  const planLimit = Number.parseInt(process.env.NOIP_PLAN_HOSTNAME_LIMIT ?? "250", 10);

  const [result] = await db.select({ total: count() }).from(dynDnsConfig).where(eq(dynDnsConfig.status, "active"));

  const total = result?.total ?? 0;

  return c.json({
    data: {
      activeHostnameCount: total,
      planLimit,
      usagePercent: Math.round((total / planLimit) * 100),
    },
  });
});

export default noipRouter;
