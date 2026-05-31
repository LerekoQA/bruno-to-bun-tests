import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";

import { db } from "../db";
import { billingRates } from "../db/schemas/billingRates";
import { dataOrigin } from "../db/schemas/dataOrigin";
import { sensors } from "../db/schemas/sensors";
import { sites } from "../db/schemas/sites";
import { canAccessSite } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { Permissions, Resource } from "../models/user/permissions";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { zQueryId } from "../util/zodHelpers";
import { type WireguardClient, getWireguardClient } from "../wireguard/client";
import { cameraScanSchema } from "../models/wireguard/schema";

const logger = baseLogger.child({ label: "WIREGUARD-ROUTER" });
const wireguardRouter = new Hono<{ Variables: ValidatedVariables }>();

async function checkBillingRate(siteId: number) {
  const [siteData] = await db
    .select({ dataOriginName: dataOrigin.name })
    .from(sites)
    .leftJoin(billingRates, eq(sites.billingRateId, billingRates.id))
    .leftJoin(dataOrigin, eq(billingRates.dataOriginId, dataOrigin.id))
    .where(eq(sites.id, siteId));
  logger.debug("Billing rate data origin", { siteId, dataOriginName: siteData?.dataOriginName });
  return siteData?.dataOriginName === "alert_smtp_client";
}

async function withWireguard(
  c: Context<{ Variables: ValidatedVariables }>,
  siteId: number,
  fn: (client: WireguardClient) => Promise<Response>,
): Promise<Response> {
  const siteAccess = await canAccessSite(siteId, c);
  if (!siteAccess) {
    return c.json({ errorMessage: "Forbidden" }, 403);
  }

  const client = getWireguardClient();
  if (!client) {
    return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
  }

  try {
    return await fn(client);
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Internal server error" }, 500);
  }
}

const siteIdParamSchema = z.object({ siteId: zQueryId });

const wireguardDeviceSchema = z.object({
  device_type: z.enum(["mikrotik", "teltonika"]),
  ip: z.string(),
  username: z.string(),
  password: z.string(),
  port: z.number().optional(),
  use_https: z.boolean().default(false),
});

wireguardRouter.get("/:siteId", zValidator("param", siteIdParamSchema), checkPermissions([Resource.Site, Permissions.Read]), async c => {
  const { siteId } = c.req.valid("param");
  return withWireguard(c, siteId, client => client.getPeer(siteId));
});

wireguardRouter.get(
  "/:siteId/check-router",
  zValidator("param", siteIdParamSchema),
  checkPermissions([Resource.Site, Permissions.Read]),
  async c => {
    const { siteId } = c.req.valid("param");
    return withWireguard(c, siteId, client => client.checkRouter(siteId));
  },
);

wireguardRouter.get(
  "/:siteId/device",
  zValidator("param", siteIdParamSchema),
  checkPermissions([Resource.Site, Permissions.Read]),
  async c => {
    const { siteId } = c.req.valid("param");
    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const [site] = await db.select({ meta: sites.meta }).from(sites).where(eq(sites.id, siteId));
    if (!site) {
      return c.json({ errorMessage: "Site not found" }, 404);
    }

    const wireguardDeviceJson = site.meta?.wireguard_device;

    if (!wireguardDeviceJson) {
      return c.json({ errorMessage: "Missing wireguard device config" }, 404);
    }

    const { data, success, error } = wireguardDeviceSchema.safeParse(wireguardDeviceJson);
    if (!success) {
      logger.warn(`Error parsing wireguard device config for site ${siteId}: ${error.message}`);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
    return c.json({ wireguardDevice: data });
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

    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const wireguardDeviceData = c.req.valid("json");
    const [site] = await db.select({ meta: sites.meta }).from(sites).where(eq(sites.id, siteId));
    if (!site) {
      return c.json({ errorMessage: "Site not found" }, 404);
    }

    const updatedMeta = { ...(site.meta as Record<string, unknown>), wireguard_device: wireguardDeviceData };

    try {
      await db.update(sites).set({ meta: updatedMeta }).where(eq(sites.id, siteId));
      return c.json({ wireguardDevice: wireguardDeviceData });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

wireguardRouter.post(
  "/",
  zValidator("json", z.object({ siteId: ModelIdSchema, deviceType: z.string() })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId, deviceType } = c.req.valid("json");
    addLogContext(c, { siteId });

    const validBilling = await checkBillingRate(siteId);
    logger.debug("Billing rate check", { siteId, validBilling });
    if (!validBilling) {
      return c.json({ errorMessage: "Invalid billing rate data origin" }, 400);
    }

    return withWireguard(c, siteId, client => client.createPeer(siteId, deviceType));
  },
);

wireguardRouter.patch(
  "/",
  zValidator("json", z.object({ siteId: ModelIdSchema, deviceType: z.string() })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId, deviceType } = c.req.valid("json");
    addLogContext(c, { siteId });
    return withWireguard(c, siteId, client => client.patchPeer(siteId, deviceType));
  },
);

wireguardRouter.delete(
  "/:siteId",
  zValidator("param", siteIdParamSchema),
  checkPermissions([Resource.Site, Permissions.Delete]),
  async c => {
    const { siteId } = c.req.valid("param");
    addLogContext(c, { siteId });
    return withWireguard(c, siteId, client => client.deletePeer(siteId));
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
    return withWireguard(c, siteId, client => client.setVxlanIp(siteId, c.req.valid("json").vxlan_ip));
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

const cameraLoginSchema = z.object({
  ip: z.ipv4(),
  brand: z.string(),
  username: z.string(),
  password: z.string(),
});

wireguardRouter.post(
  "/:siteId/login",
  zValidator("param", siteIdParamSchema),
  zValidator("json", cameraLoginSchema),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    addLogContext(c, { siteId });
    return withWireguard(c, siteId, client => client.cameraLogin(siteId, c.req.valid("json")));
  },
);

wireguardRouter.post(
  "/:sensorIdStr/push-smtp",
  zValidator("param", z.object({ sensorIdStr: z.string() })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { sensorIdStr } = c.req.valid("param");
    addLogContext(c, { sensorIdStr });

    const [sensor] = await db.select({ siteId: sensors.siteId }).from(sensors).where(eq(sensors.sensorIdStr, sensorIdStr));
    if (!sensor) {
      return c.json({ errorMessage: "Sensor not found" }, 404);
    }

    return withWireguard(c, sensor.siteId, client => client.pushSmtp(sensorIdStr));
  },
);

export default wireguardRouter;
