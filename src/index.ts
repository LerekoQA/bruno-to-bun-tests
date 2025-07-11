import { Hono } from "hono";
import { except } from "hono/combine";
import { logger as honoLogger } from "hono/logger";
import { prettyJSON } from "hono/pretty-json";

import { dbReady } from "./db";
import { authFailsafe, bypassResourceCheck } from "./middleware/authFailsafe";
import { decodeUser } from "./middleware/decodeUser";
import { createZstdMiddleware } from "./middleware/zstd";
import orgsRouter from "./routes/orgs";
import usersRouter from "./routes/users";
import { redis } from "./util/cache";
import { checkConfig } from "./util/config";

import { name, version } from "../package.json";

checkConfig();

const app = new Hono({ strict: false }).basePath(process.env.DA_API_BASE_PATH || "/api/v2.0");
app.use(honoLogger(), createZstdMiddleware({ verbose: true }), prettyJSON(), authFailsafe);
app.use("/*", except("/public/*", decodeUser));

app.get("/public/alive", bypassResourceCheck, c => {
  const info = { name, version };
  if (!redis.connected) {
    return c.json({ ...info, message: "Cache not connected" }, 500);
  }
  if (!dbReady) {
    return c.json({ ...info, message: "Database not connected" }, 500);
  }
  return c.json(info);
});

app.route("/users", usersRouter);
app.route("/orgs", orgsRouter);

export default {
  port: +(process.env.DA_API_PORT || 3000),
  fetch: app.fetch,
};
