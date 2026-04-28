import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";

import { db } from "../db";
import { billingRates } from "../db/schemas/billingRates";
import { dataOrigin } from "../db/schemas/dataOrigin";
import { sites } from "../db/schemas/sites";
import { canAccessSite } from "../guards/siteAccess";
import { bypassResourceCheck } from "../middleware/authFailsafe";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { Permissions, Resource } from "../models/user/permissions";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "WIREGUARD-ROUTER" });
const wireguardRouter = new Hono<{ Variables: ValidatedVariables }>();

function getWireguardConfig() {
  const baseUrl = process.env.DA_WIREGUARD_SERVER_URL;
  const apiToken = process.env.DA_WIREGUARD_SERVER_API_TOKEN;
  if (!baseUrl || !apiToken) {
    logger.error(
      `WireGuard server is not configured: ${!baseUrl ? "DA_WIREGUARD_SERVER_URL" : "DA_WIREGUARD_SERVER_API_TOKEN"} is not set`,
    );
    return null;
  }
  return { baseUrl, apiToken };
}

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

wireguardRouter.get("/virtual-subnet/random", bypassResourceCheck, checkPermissions([Resource.Site, Permissions.Read]), async c => {
  const wg = getWireguardConfig();
  if (!wg) {
    return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
  }

  try {
    const response = await fetch(`${wg.baseUrl}/peers/virtual-subnet/random`, {
      headers: { "x-api-key": wg.apiToken },
    });
    const responseBody = await response.text();
    return new Response(responseBody, {
      status: response.status,
      headers: { "Content-Type": response.headers.get("Content-Type") || "application/json" },
    });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Internal server error" }, 500);
  }
});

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
  const siteAccess = await canAccessSite(siteId, c);
  if (!siteAccess) {
    return c.json({ errorMessage: "Forbidden" }, 403);
  }

  const wg = getWireguardConfig();
  if (!wg) {
    return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
  }

  try {
    const response = await fetch(`${wg.baseUrl}/peers/${siteId}`, {
      headers: { "x-api-key": wg.apiToken },
    });
    const responseBody = await response.text();
    return new Response(responseBody, {
      status: response.status,
      headers: { "Content-Type": response.headers.get("Content-Type") || "application/json" },
    });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Internal server error" }, 500);
  }
});

wireguardRouter.get(
  "/:siteId/check-router",
  zValidator("param", siteIdParamSchema),
  checkPermissions([Resource.Site, Permissions.Read]),
  async c => {
    const { siteId } = c.req.valid("param");
    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const wg = getWireguardConfig();
    if (!wg) {
      return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
    }

    try {
      const response = await fetch(`${wg.baseUrl}/peers/${siteId}/check-router`, {
        headers: { "x-api-key": wg.apiToken },
      });
      const responseBody = await response.text();
      return new Response(responseBody, {
        status: response.status,
        headers: { "Content-Type": response.headers.get("Content-Type") || "application/json" },
      });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

wireguardRouter.get(
  "/:siteId/subnet-mappings",
  zValidator("param", siteIdParamSchema),
  checkPermissions([Resource.Site, Permissions.Read]),
  async c => {
    const { siteId } = c.req.valid("param");
    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const wg = getWireguardConfig();
    if (!wg) {
      return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
    }

    try {
      const response = await fetch(`${wg.baseUrl}/peers/${siteId}/subnet-mappings`, {
        headers: { "x-api-key": wg.apiToken },
      });
      const responseBody = await response.text();
      return new Response(responseBody, {
        status: response.status,
        headers: { "Content-Type": response.headers.get("Content-Type") || "application/json" },
      });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

const subnetMappingSchema = z.array(z.object({ real: z.string(), virtual: z.string(), name: z.string() }));

wireguardRouter.put(
  "/:siteId/subnet-mappings",
  zValidator("param", siteIdParamSchema),
  zValidator("json", subnetMappingSchema),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("param");
    addLogContext(c, { siteId });

    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const wg = getWireguardConfig();
    if (!wg) {
      return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
    }

    try {
      const response = await fetch(`${wg.baseUrl}/peers/${siteId}/subnet-mappings`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": wg.apiToken,
        },
        body: JSON.stringify(c.req.valid("json")),
      });
      const responseBody = await response.text();
      return new Response(responseBody, {
        status: response.status,
        headers: { "Content-Type": response.headers.get("Content-Type") || "application/json" },
      });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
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

    const wireguardDeviceJson = (site.meta as Record<string, unknown>)?.wireguard_device;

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

    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const validBilling = await checkBillingRate(siteId);
    logger.debug("Billing rate check", { siteId, validBilling });
    if (!validBilling) {
      return c.json({ errorMessage: "Invalid billing rate data origin" }, 400);
    }

    const wg = getWireguardConfig();
    if (!wg) {
      return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
    }

    try {
      const response = await fetch(`${wg.baseUrl}/peers`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": wg.apiToken,
        },
        body: JSON.stringify({ site_id: siteId, device_type: deviceType }),
      });
      const responseBody = await response.text();
      return new Response(responseBody, {
        status: response.status,
        headers: { "Content-Type": response.headers.get("Content-Type") || "application/json" },
      });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

wireguardRouter.patch(
  "/",
  zValidator("json", z.object({ siteId: ModelIdSchema, deviceType: z.string() })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId, deviceType } = c.req.valid("json");
    addLogContext(c, { siteId });

    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const wg = getWireguardConfig();
    if (!wg) {
      return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
    }

    try {
      const response = await fetch(`${wg.baseUrl}/peers`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": wg.apiToken,
        },
        body: JSON.stringify({ site_id: siteId, device_type: deviceType }),
      });
      const responseBody = await response.text();
      return new Response(responseBody, {
        status: response.status,
        headers: { "Content-Type": response.headers.get("Content-Type") || "application/json" },
      });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

export default wireguardRouter;
