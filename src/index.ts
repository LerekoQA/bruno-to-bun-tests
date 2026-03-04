import { swaggerUI } from "@hono/swagger-ui";
import { OpenAPIHono } from "@hono/zod-openapi";
import { except } from "hono/combine";
import { cors } from "hono/cors";
import { logger as honoLogger } from "hono/logger";
import { prettyJSON } from "hono/pretty-json";
import packageDef from "../package.json";
import { checkDbConnection } from "./db";
import { checkElasticConnection } from "./elastic";
import { authFailsafe } from "./middleware/authFailsafe";
import { decodeUser } from "./middleware/decodeUser";
import alertsRouter from "./routes/alerts";
import analyticsRouter from "./routes/analytics";
import eventsRouter from "./routes/events";
import inferencesRouter from "./routes/inferences";
import orgsRouter from "./routes/orgs";
import rolesRouter from "./routes/roles";
import sensorRouter from "./routes/sensors";
import usersRouter from "./routes/users";
import webRolesRouter from "./routes/webRoles";
import { redis } from "./util/cache";
import { checkConfig } from "./util/config";
import { customHonoLogFunction } from "./util/logger";

checkConfig();

const apiPrefix = process.env.DA_API_BASE_PATH || "/api/v2.0";

const app = new OpenAPIHono({ strict: false }).basePath(apiPrefix);
app.use("/*", cors());

app.use(honoLogger(customHonoLogFunction), prettyJSON());

// exclude a few public routes from the auth check
app.use("/*", except([`${apiPrefix}/public/*`, `${apiPrefix}/analytics/*`], authFailsafe));
app.use("/*", except([`${apiPrefix}/public/*`, `${apiPrefix}/analytics/*`], decodeUser));

app.get("/public/alive", async c => {
  const info = { name: packageDef.name, version: packageDef.version };
  if (!(await redis.ping())) {
    return c.json({ ...info, message: "Cache not connected" }, 500);
  }

  if (!(await checkDbConnection())) {
    return c.json({ ...info, message: "Database not connected" }, 500);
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
app.route("/webRoles", webRolesRouter);
app.route("/events", eventsRouter);
app.route("/alerts", alertsRouter);
app.route("/inferences", inferencesRouter);
app.route("/analytics", analyticsRouter);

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

export default {
  port: +(process.env.DA_API_PORT || 3000),
  fetch: app.fetch,
};
