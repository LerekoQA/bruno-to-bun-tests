import { zValidator } from "@hono/zod-validator";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";

import { getHubBySiteId } from "../db/queries/hubs";
import { getSensorsBySensorIdStrs } from "../db/queries/sensors";
import { getSiteBillingDataOriginName, getSiteMeta, getSiteOrgContext, setSiteWireguardDevice } from "../db/queries/sites";
import { indexUserActivity } from "../elastic";
import { canAccessSite, canAccessSites } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { SecondSchema } from "../models/common/seconds";
import { ActionType } from "../models/elastic/userActivity";
import { Permissions, Resource } from "../models/user/permissions";
import { cameraScanSchema, TunnelRole, TunnelRoleSchema } from "../models/wireguard/schema";
import { ForbiddenError, NotFoundError } from "../util/errors";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { zPortNumber, zQueryId } from "../util/zodHelpers";
import { getWireguardClient, type WireguardClient } from "../wireguard/client";

const logger = baseLogger.child({ label: "WIREGUARD-ROUTER" });
const wireguardRouter = new Hono<{ Variables: ValidatedVariables }>();

const allowedDataOrigins = ["alert_smtp_client", "wireguard_hub"];

async function checkBillingRate(siteId: number) {
  const dataOriginName = await getSiteBillingDataOriginName(siteId);
  logger.debug("Billing rate data origin", { siteId, dataOriginName });
  return !!dataOriginName && allowedDataOrigins.includes(dataOriginName);
}

async function withWireguard(
  c: Context<{ Variables: ValidatedVariables }>,
  siteId: number | null,
  fn: (client: WireguardClient) => Promise<Response>,
): Promise<Response> {
  try {
    if (siteId !== null) {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        throw new ForbiddenError("Forbidden");
      }
    }

    const client = getWireguardClient();
    if (!client) {
      return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
    }

    return await fn(client);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return c.json({ errorMessage: err.message }, 403);
    }
    if (err instanceof NotFoundError) {
      return c.json({ errorMessage: err.message }, 404);
    }
    logger.error(err);
    return c.json({ errorMessage: "Internal server error" }, 500);
  }
}

function logWireguardActivity(c: Context<{ Variables: ValidatedVariables }>, siteId: number, activityDetail: Record<string, unknown>) {
  getSiteOrgContext(siteId)
    .then(site =>
      indexUserActivity(
        {
          actionType: ActionType.WireguardAction,
          byUserId: c.var.user.userId,
          byUsername: c.var.user.username,
          byEntryOrgId: c.var.user.entryOrgId,
          orgId: site.orgId ?? undefined,
          orgName: site.orgName,
          siteId,
          siteName: site.siteName,
          created: new Date().toISOString(),
          strActivityDetail: JSON.stringify(activityDetail),
        },
        activityDetail,
      ),
    )
    .catch(err => logger.warn("Failed to log wireguard activity:", err));
}

const siteIdParamSchema = z.object({ siteId: zQueryId });
const ttlBodySchema = z.object({ ttlSeconds: SecondSchema.optional() });

const peerBodySchema = z.object({
  siteId: ModelIdSchema,
  deviceType: z.string(),
  tunnelRole: TunnelRoleSchema.default(TunnelRole.Primary),
  // Alt subnet name from GET /wireguard/subnets; omit to use the main subnet.
  subnet: z.string().optional(),
});

const wireguardDeviceSchema = z.object({
  device_type: z.enum(["mikrotik", "teltonika"]),
  ip: z.string(),
  username: z.string(),
  port: zPortNumber.optional(),
  use_https: z.boolean().default(false),
});

wireguardRouter.get("/subnets", checkPermissions([Resource.Site, Permissions.Read]), async c => {
  return withWireguard(c, null, client => client.listSubnets());
});

wireguardRouter.get("/:siteId", zValidator("param", siteIdParamSchema), checkPermissions([Resource.Site, Permissions.Read]), async c => {
  const { siteId } = c.req.valid("param");
  return withWireguard(c, siteId, client => client.getPeer(siteId));
});

wireguardRouter.post(
  "/:siteId/check-router",
  zValidator("param", siteIdParamSchema),
  zValidator("json", z.object({ password: z.string() })),
  checkPermissions([Resource.Site, Permissions.Read]),
  async c => {
    const { siteId } = c.req.valid("param");
    const { password } = c.req.valid("json");
    return withWireguard(c, siteId, client => client.checkRouter(siteId, password));
  },
);

wireguardRouter.get(
  "/:siteId/device",
  zValidator("param", siteIdParamSchema),
  checkPermissions([Resource.Site, Permissions.Read]),
  async c => {
    const { siteId } = c.req.valid("param");
    try {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        throw new ForbiddenError("Forbidden");
      }

      const site = await getSiteMeta(siteId);
      if (!site) {
        throw new NotFoundError("Site not found");
      }

      const wireguardDeviceJson = site.meta?.wireguard_device;
      if (!wireguardDeviceJson) {
        throw new NotFoundError("Missing wireguard device config");
      }

      const { data, success, error } = wireguardDeviceSchema.safeParse(wireguardDeviceJson);
      if (!success) {
        logger.warn(`Error parsing wireguard device config for site ${siteId}: ${error.message}`);
        return c.json({ errorMessage: "Internal server error" }, 500);
      }
      return c.json({ wireguardDevice: data });
    } catch (err) {
      if (err instanceof ForbiddenError) {
        return c.json({ errorMessage: err.message }, 403);
      }
      if (err instanceof NotFoundError) {
        return c.json({ errorMessage: err.message }, 404);
      }
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

wireguardRouter.put(
  "/:siteId/device",
  zValidator("param", siteIdParamSchema),
  zValidator("json", wireguardDeviceSchema),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    addLogContext(c, { siteId });

    try {
      const siteAccess = await canAccessSite(siteId, c);
      if (!siteAccess) {
        throw new ForbiddenError("Forbidden");
      }

      const wireguardDeviceData = c.req.valid("json");
      const updated = await setSiteWireguardDevice(siteId, wireguardDeviceData);
      if (!updated) {
        throw new NotFoundError("Site not found");
      }

      return c.json({ wireguardDevice: wireguardDeviceData });
    } catch (err) {
      if (err instanceof ForbiddenError) {
        return c.json({ errorMessage: err.message }, 403);
      }
      if (err instanceof NotFoundError) {
        return c.json({ errorMessage: err.message }, 404);
      }
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

wireguardRouter.post("/", zValidator("json", peerBodySchema), checkPermissions([Resource.Site, Permissions.Update]), async c => {
  const { siteId, deviceType, tunnelRole, subnet } = c.req.valid("json");
  addLogContext(c, { siteId });

  const validBilling = await checkBillingRate(siteId);
  logger.debug("Billing rate check", { siteId, validBilling });
  if (!validBilling) {
    return c.json({ errorMessage: "Invalid billing rate data origin" }, 400);
  }

  return withWireguard(c, siteId, async client => {
    const res = await client.createPeer(siteId, deviceType, tunnelRole, subnet);
    if (res.ok) {
      logWireguardActivity(c, siteId, { action: "create_peer", deviceType, tunnelRole, subnet });
    }
    return res;
  });
});

wireguardRouter.patch("/", zValidator("json", peerBodySchema), checkPermissions([Resource.Site, Permissions.Update]), async c => {
  const { siteId, deviceType, tunnelRole, subnet } = c.req.valid("json");
  addLogContext(c, { siteId });
  return withWireguard(c, siteId, async client => {
    const res = await client.patchPeer(siteId, deviceType, tunnelRole, subnet);
    if (res.ok) {
      logWireguardActivity(c, siteId, { action: "patch_peer", deviceType, tunnelRole, subnet });
    }
    return res;
  });
});

wireguardRouter.delete(
  "/:siteId",
  zValidator("param", siteIdParamSchema),
  checkPermissions([Resource.Site, Permissions.Delete]),
  async c => {
    const { siteId } = c.req.valid("param");
    addLogContext(c, { siteId });
    return withWireguard(c, siteId, async client => {
      const res = await client.deletePeer(siteId);
      if (res.ok) {
        logWireguardActivity(c, siteId, { action: "delete_peer" });
      }
      return res;
    });
  },
);

wireguardRouter.get(
  "/:siteId/vxlan-ip",
  zValidator("param", siteIdParamSchema),
  checkPermissions([Resource.Site, Permissions.Read]),
  async c => {
    const { siteId } = c.req.valid("param");
    return withWireguard(c, siteId, client => client.getVxlanIp(siteId));
  },
);

wireguardRouter.put(
  "/:siteId/vxlan-ip",
  zValidator("param", siteIdParamSchema),
  zValidator("json", z.object({ vxlan_ip: z.cidrv4() })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    addLogContext(c, { siteId });
    const { vxlan_ip: vxlanIp } = c.req.valid("json");
    return withWireguard(c, siteId, async client => {
      const res = await client.setVxlanIp(siteId, vxlanIp);
      if (res.ok) {
        logWireguardActivity(c, siteId, { action: "set_vxlan_ip", vxlanIp });
      }
      return res;
    });
  },
);

wireguardRouter.post(
  "/:siteId/activation-code",
  zValidator("param", siteIdParamSchema),
  zValidator("json", ttlBodySchema),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    const { ttlSeconds } = c.req.valid("json");
    addLogContext(c, { siteId });
    return withWireguard(c, siteId, async client => {
      const hub = await getHubBySiteId(siteId);
      if (!hub) {
        throw new NotFoundError("Hub not found for site");
      }

      const res = await client.issueActivationCode(hub.hubIdStr, ttlSeconds);
      if (res.ok) {
        logWireguardActivity(c, siteId, { action: "issue_activation_code" });
      }
      return res;
    });
  },
);

// Wipes the site's tunnel and mints a fresh activation code, for a device
// that was deactivated locally or is moving to another site.
wireguardRouter.post(
  "/:siteId/reactivate",
  zValidator("param", siteIdParamSchema),
  zValidator("json", ttlBodySchema),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    const { ttlSeconds } = c.req.valid("json");
    addLogContext(c, { siteId });
    return withWireguard(c, siteId, async client => {
      const hub = await getHubBySiteId(siteId);
      if (!hub) {
        throw new NotFoundError("Hub not found for site");
      }

      const res = await client.reactivate(hub.hubIdStr, ttlSeconds);
      if (res.ok) {
        logWireguardActivity(c, siteId, { action: "reactivate" });
      }
      return res;
    });
  },
);

wireguardRouter.post(
  "/:siteId/scan",
  zValidator("param", siteIdParamSchema),
  zValidator("json", cameraScanSchema),
  checkPermissions([Resource.Site, Permissions.Read]),
  async c => {
    const { siteId } = c.req.valid("param");
    addLogContext(c, { siteId });
    return withWireguard(c, siteId, client => client.scanCameras(siteId, c.req.valid("json")));
  },
);

wireguardRouter.post(
  "/push-smtp",
  zValidator("json", z.object({ sensorIdStrs: z.array(z.string()).min(1) })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { sensorIdStrs } = c.req.valid("json");
    addLogContext(c, { sensorIdStrs });

    try {
      const found = await getSensorsBySensorIdStrs(sensorIdStrs);
      if (found.length !== sensorIdStrs.length) {
        throw new NotFoundError("One or more sensors not found");
      }

      const siteIds = [...new Set(found.map(s => s.siteId))];
      const hasAccess = await canAccessSites(siteIds, c);
      if (!hasAccess) {
        throw new ForbiddenError("Forbidden");
      }

      const client = getWireguardClient();
      if (!client) {
        return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
      }

      const res = await client.pushSmtp(sensorIdStrs);
      if (res.ok) {
        for (const sid of siteIds) {
          const siteSensorIdStrs = found.filter(s => s.siteId === sid).map(s => s.sensorIdStr);
          logWireguardActivity(c, sid, { action: "push_smtp", sensorIdStrs: siteSensorIdStrs });
        }
      }
      return res;
    } catch (err) {
      if (err instanceof ForbiddenError) {
        return c.json({ errorMessage: err.message }, 403);
      }
      if (err instanceof NotFoundError) {
        return c.json({ errorMessage: err.message }, 404);
      }
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

export default wireguardRouter;
