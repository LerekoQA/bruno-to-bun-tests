import { Hono } from "hono";
import { getConnInfo } from "hono/bun";

import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "ANALYTICS-ROUTER" });
const analyticsRouter = new Hono();

// Tunnel for Sentry, based on https://docs.sentry.io/platforms/javascript/guides/react/troubleshooting/#using-the-tunnel-option
const SENTRY_HOST = "o4509914500694016.ingest.de.sentry.io";
const SENTRY_PROJECT_IDS = ["4510551288119376", "4510758466027600"];

analyticsRouter.post("/sentry/tunnel", async c => {
  try {
    const envelopeBytes = await c.req.arrayBuffer();
    const envelope = new TextDecoder().decode(envelopeBytes);
    const piece = envelope.split("\n")[0];

    if (!piece) {
      return c.text("Invalid Sentry envelope header", 400);
    }

    const header = JSON.parse(piece);
    const dsn = new URL(header.dsn);
    const projectId = dsn?.pathname?.replace("/", "");
    if (dsn?.hostname !== SENTRY_HOST) {
      return c.text(`Invalid sentry hostname: ${dsn.hostname}`, 400);
    }
    if (!projectId || !SENTRY_PROJECT_IDS.includes(projectId)) {
      return c.text(`Invalid sentry project id: ${projectId}`, 400);
    }

    const info = getConnInfo(c);
    const upstreamSentryUrl = `https://${SENTRY_HOST}/api/${projectId}/envelope/`;
    await fetch(upstreamSentryUrl, {
      method: "POST",
      body: envelopeBytes,
      headers: {
        "x-forwarded-for": c.req.header("cf-connecting-ip") || c.req.header("x-forwarded-for") || info.remote.address || "",
      },
    });
    return c.json({}, { status: 200 });
  } catch (e) {
    logger.warn("error tunneling to sentry", e);
    return c.json({ error: "error tunneling to sentry" }, { status: 500 });
  }
});

export default analyticsRouter;
