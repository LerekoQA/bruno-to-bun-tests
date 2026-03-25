import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";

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
import { logger as baseLogger } from "../util/logger";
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

wireguardRouter.post(
  "/",
  zValidator("json", z.object({ siteId: ModelIdSchema, deviceType: z.string() })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId, deviceType } = c.req.valid("json");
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
