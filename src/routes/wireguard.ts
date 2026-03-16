import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";

import { db } from "../db";
import { billingRates } from "../db/schemas/billingRates";
import { sites } from "../db/schemas/sites";
import { canAccessSite } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "WIREGUARD-ROUTER" });
const wireguardRouter = new Hono<{ Variables: ValidatedVariables }>();

wireguardRouter.get("/", checkPermissions([Resource.Site, Permissions.Read]), async c => {
  return c.json({}, 200);
});

wireguardRouter.post(
  "/",
  zValidator("json", z.object({ siteId: ModelIdSchema })),
  checkPermissions([Resource.Site, Permissions.Update]),
  async c => {
    const { siteId } = c.req.valid("json");
    const siteAccess = await canAccessSite(siteId, c);
    if (!siteAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const [siteData] = await db
      .select({ product: billingRates.product })
      .from(sites)
      .leftJoin(billingRates, eq(sites.billingRateId, billingRates.id))
      .where(eq(sites.id, siteId));

    if (!siteData || siteData.product !== "alert_smtp_client") {
      return c.json({ errorMessage: "Invalid billing rate data origin" }, 400);
    }

    const wireguardUrl = process.env.DA_WIREGUARD_SERVER_URL;
    const wireguardToken = process.env.DA_WIREGUARD_SERVER_API_TOKEN;
    if (!wireguardUrl || !wireguardToken) {
      logger.error(
        `WireGuard server is not configured: ${!wireguardUrl ? "DA_WIREGUARD_SERVER_URL" : "DA_WIREGUARD_SERVER_API_TOKEN"} is not set`,
      );
      return c.json({ errorMessage: "WireGuard server is not configured" }, 501);
    }

    try {
      const response = await fetch(wireguardUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": wireguardToken,
        },
        body: JSON.stringify({ site_id: siteId }),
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
