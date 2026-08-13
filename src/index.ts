import "./instrument";
import { swaggerUI } from "@hono/swagger-ui";
import { OpenAPIHono } from "@hono/zod-openapi";
import * as Sentry from "@sentry/bun";
import { websocket } from "hono/bun";
import { except } from "hono/combine";
import { compress } from "hono/compress";
import { contextStorage } from "hono/context-storage";
import { cors } from "hono/cors";
import { logger as honoLogger } from "hono/logger";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import packageDef from "~/package.json";

import { startAuraCalloutPoller } from "./aura/calloutPoller";
import { checkDbConnection } from "./db";
import { checkTimescaleConnection } from "./db/timescale";
import { checkElasticConnection } from "./elastic";
import { authFailsafe } from "./middleware/authFailsafe";
import { decodeUser } from "./middleware/decodeUser";
import { sentryRouteName } from "./middleware/sentryRouteName";
import { startAlertStream } from "./realtime/alertStream";
import { startBroadcastSubscriber } from "./realtime/broadcast";
import alertsRouter from "./routes/alerts";
import analyticsRouter from "./routes/analytics";
import dolynkRouter from "./routes/dolynk";
import eventsRouter from "./routes/events";
import hubsRouter from "./routes/hubs";
import inferencesRouter from "./routes/inferences";
import mediaRouter from "./routes/media";
import monitoringRequestsRouter from "./routes/monitoringRequests";
import noipRouter from "./routes/noip";
import orgsRouter from "./routes/orgs";
import rolesRouter from "./routes/roles";
import searchRouter from "./routes/search";
import sensorRouter from "./routes/sensors";
import sitesRouter from "./routes/sites";
import telegramRouter from "./routes/telegram";
import usersRouter from "./routes/users";
import vmsRouter from "./routes/vms";
import webRolesRouter from "./routes/webRoles";
import wireguardRouter from "./routes/wireguard";
import sceneIqRouter from "./sceneiq";
import { redis } from "./util/cache";
import { apiPrefix, checkConfig } from "./util/config";
import { ApiError, ForbiddenError, NotFoundError } from "./util/errors";
import { addLogContext, logger as baseLogger, customHonoLogFunction } from "./util/logger";
import { startSnapshotJob } from "./util/scheduledJob";
import { shutdownSha512Pool } from "./util/sha512CryptPool";

checkConfig();

const app = new OpenAPIHono({ strict: false }).basePath(apiPrefix);

// Map thrown domain errors to responses. Routes may `throw` these instead of catch-and-return; anything
// unmapped falls through as a 500 and is captured by Sentry below (with the real stack).
app.onError((err, c) => {
  if (err instanceof NotFoundError) {
    return c.json({ error: err.message }, 404);
  }
  if (err instanceof ForbiddenError) {
    return c.json({ error: err.message }, 403);
  }
  if (err instanceof ApiError) {
    return c.json({ error: err.message }, err.status as ContentfulStatusCode);
  }
  baseLogger.error(`Unhandled error on ${c.req.method} ${c.req.path}: ${err.message}`, {
    stack: err.stack,
    cause: String(err.cause ?? ""),
  });
  return c.json({ error: "Internal server error" }, 500);
});

// Only capture events that carry an actual thrown error (`c.error`) — status alone isn't enough, since the
// codebase mostly catch-and-returns `c.json(..., 5xx)` with nothing thrown, which would send stackless junk.
// Auth failures (401/403) are expected and excluded.
const AUTH_ERROR_STATUSES = new Set([401, 403]);

// Must be registered before any route/middleware below — Hono only runs middleware added via `.use()`
// for routes registered AFTER it, so this can't be moved to the end without silently losing error capture.
Sentry.setupHonoErrorHandler(app, {
  shouldHandleError: c => Boolean(c.error) && !AUTH_ERROR_STATUSES.has(c.res.status),
});
app.use("/*", sentryRouteName);

app.use("/*", cors());

app.use(contextStorage());
app.use("/*", async (c, next) => {
  addLogContext(c, { requestId: c.req.header("x-request-id") ?? crypto.randomUUID() });
  await next();
});

app.use(honoLogger(customHonoLogFunction), compress());

// exclude a few public routes from the auth check (vms has its own middleware)
// all /noip/* routes (including usage/*) use the global middleware
// The alert-thumbnail media route is token-authenticated (see src/routes/media) — the signed token
// IS the auth, mirroring how vms/alerts/thumbnail is exempted below.
const unauthedRoutes = [`${apiPrefix}/public/*`, `${apiPrefix}/analytics/*`, `${apiPrefix}/vms/*`, `${apiPrefix}/media/alert-thumbnail`];
app.use("/*", except(unauthedRoutes, authFailsafe));
app.use("/*", except(unauthedRoutes, decodeUser));

app.get("/public/alive", async c => {
  const info = { name: packageDef.name, version: packageDef.version };
  if (!(await redis.ping())) {
    return c.json({ ...info, message: "Cache not connected" }, 500);
  }

  if (!(await checkDbConnection())) {
    return c.json({ ...info, message: "Database not connected" }, 500);
  }

  if (!(await checkTimescaleConnection())) {
    return c.json({ ...info, message: "Timescale not connected" }, 500);
  }

  if (!(await checkElasticConnection())) {
    return c.json({ ...info, message: "Elasticsearch not connected" }, 500);
  }
  return c.json(info);
});

// Throws so we can verify Sentry error capture in deployed environments.
app.get("/public/debug-sentry", () => {
  throw new Error("Sentry test error");
});

app.route("/users", usersRouter);
app.route("/orgs", orgsRouter);
app.route("/roles", rolesRouter);
app.route("/sensors", sensorRouter);
app.route("/hubs", hubsRouter);
app.route("/sites", sitesRouter);
app.route("/webRoles", webRolesRouter);
app.route("/events", eventsRouter);
app.route("/alerts", alertsRouter);
app.route("/inferences", inferencesRouter);
app.route("/analytics", analyticsRouter);
app.route("/vms", vmsRouter);
app.route("/media", mediaRouter);
app.route("/wireguard", wireguardRouter);
app.route("/dolynk", dolynkRouter);
app.route("/telegram", telegramRouter);
app.route("/noip", noipRouter);
app.route("/sceneiq", sceneIqRouter);
app.route("/search", searchRouter);
app.route("/monitoring-requests", monitoringRequestsRouter);

// OpenAPI and Swagger UI
app.doc("/public/doc", {
  openapi: "3.0.0",
  info: {
    description: packageDef.description,
    version: packageDef.version,
    title: packageDef.name,
  },
});
app.get("/public/ui", swaggerUI({ url: `${apiPrefix}/public/doc` }));
app.openAPIRegistry.registerComponent("securitySchemes", "Bearer", {
  type: "http",
  scheme: "bearer",
});

startSnapshotJob();

const memoryLogger = baseLogger.child({ label: "MEMORY" });
setInterval(() => {
  const m = process.memoryUsage();
  memoryLogger.info("usage", {
    rssMb: Math.round(m.rss / 1024 / 1024),
    heapUsedMb: Math.round(m.heapUsed / 1024 / 1024),
    heapTotalMb: Math.round(m.heapTotal / 1024 / 1024),
    externalMb: Math.round(m.external / 1024 / 1024),
    arrayBuffersMb: Math.round(m.arrayBuffers / 1024 / 1024),
  });
}, 60_000);

const server = Bun.serve({
  port: +(process.env.DA_API_PORT || 3000),
  fetch: app.fetch,
  // Bun auto-pings WS connections at roughly half the idleTimeout, so 40s means a ping every 20s of idle.
  // That keeps traffic flowing well inside the nginx ingress 60s proxy-read/send-timeout, which
  // otherwise kills quiet sockets within a minute.
  websocket: { ...websocket, idleTimeout: 40 },
  idleTimeout: 120, // seconds — HTTP connection idle timeout
});

// Live-alert pipeline needs the server handle for server.publish / server.subscriberCount.
const alertStream = startAlertStream(server);

// broadcast events to its own local WS subscribers via server.publish.
const broadcastSubscriber = startBroadcastSubscriber(server);

const auraCalloutPoller = startAuraCalloutPoller();

const serverLogger = baseLogger.child({ label: "SERVER" });

// Graceful shutdown: stop the poll/read loops and close the reader's long-lived Redis connection, then
// force-close active connections (open WS sockets would otherwise keep the server up). Without this the
// default signal action kills the process mid-poll and drops the reader's blocking XREAD socket.
async function shutdown(signal: string): Promise<void> {
  serverLogger.info(`${signal} received, shutting down`);
  alertStream.stop();
  broadcastSubscriber.stop();
  auraCalloutPoller.stop();
  server.stop(true);
  await shutdownSha512Pool();
  // Flush buffered Sentry events before exit — SIGTERM on a k8s rolling deploy would otherwise drop them.
  await Sentry.close(2000);
  process.exit(0);
}
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

serverLogger.info(`listening on :${server.port}`);
