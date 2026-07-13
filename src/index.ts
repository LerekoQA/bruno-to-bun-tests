import { swaggerUI } from "@hono/swagger-ui";
import { OpenAPIHono } from "@hono/zod-openapi";
import { websocket } from "hono/bun";
import { except } from "hono/combine";
import { contextStorage } from "hono/context-storage";
import { cors } from "hono/cors";
import { logger as honoLogger } from "hono/logger";
import { prettyJSON } from "hono/pretty-json";
import packageDef from "../package.json";
import { checkDbConnection } from "./db";
import { checkTimescaleConnection } from "./db/timescale";
import { checkElasticConnection } from "./elastic";
import { authFailsafe } from "./middleware/authFailsafe";
import { decodeUser } from "./middleware/decodeUser";
import alertsRouter from "./routes/alerts";
import analyticsRouter from "./routes/analytics";
import eventsRouter from "./routes/events";
import inferencesRouter from "./routes/inferences";
import dolynkRouter from "./routes/dolynk";
import noipRouter from "./routes/noip";
import orgsRouter from "./routes/orgs";
import rolesRouter from "./routes/roles";
import searchRouter from "./routes/search";
import sensorRouter from "./routes/sensors";
import sitesRouter from "./routes/sites";
import usersRouter from "./routes/users";
import vmsRouter from "./routes/vms";
import webRolesRouter from "./routes/webRoles";
import wireguardRouter from "./routes/wireguard";
import sceneIqRouter from "./sceneiq";
import { startAuraCalloutPoller } from "./aura/calloutPoller";
import { startAlertStream } from "./realtime/alertStream";
import { startBroadcastSubscriber } from "./realtime/broadcast";
import { redis } from "./util/cache";
import { apiPrefix, checkConfig } from "./util/config";
import { addLogContext, logger as baseLogger, customHonoLogFunction } from "./util/logger";
import { startSnapshotJob } from "./util/scheduledJob";
import monitoringRequestsRouter from "./routes/monitoringRequests";

checkConfig();

const app = new OpenAPIHono({ strict: false }).basePath(apiPrefix);
app.use("/*", cors());

app.use(contextStorage());
app.use("/*", async (c, next) => {
  addLogContext(c, { requestId: c.req.header("x-request-id") ?? crypto.randomUUID() });
  await next();
});

app.use(honoLogger(customHonoLogFunction), prettyJSON());

// exclude a few public routes from the auth check (vms has its own middleware)
// all /noip/* routes (including usage/*) use the global middleware
app.use("/*", except([`${apiPrefix}/public/*`, `${apiPrefix}/analytics/*`, `${apiPrefix}/vms/*`], authFailsafe));
app.use("/*", except([`${apiPrefix}/public/*`, `${apiPrefix}/analytics/*`, `${apiPrefix}/vms/*`], decodeUser));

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

app.route("/users", usersRouter);
app.route("/orgs", orgsRouter);
app.route("/roles", rolesRouter);
app.route("/sensors", sensorRouter);
app.route("/sites", sitesRouter);
app.route("/webRoles", webRolesRouter);
app.route("/events", eventsRouter);
app.route("/alerts", alertsRouter);
app.route("/inferences", inferencesRouter);
app.route("/analytics", analyticsRouter);
app.route("/vms", vmsRouter);
app.route("/wireguard", wireguardRouter);
app.route("/dolynk", dolynkRouter);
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
  websocket,
  idleTimeout: 120, // seconds — Bun auto-pings WS connections, so this is a hard upper bound on truly-dead sockets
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
function shutdown(signal: string): void {
  serverLogger.info(`${signal} received, shutting down`);
  alertStream.stop();
  broadcastSubscriber.stop();
  auraCalloutPoller.stop();
  server.stop(true);
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

serverLogger.info(`listening on :${server.port}`);
