import { Hono } from "hono";
import { except } from "hono/combine";
import { logger as honoLogger } from "hono/logger";
import { prettyJSON } from "hono/pretty-json";

import { decodeUser } from "./middleware/decodeUser";
import { createZstdMiddleware } from "./middleware/zstd";
import orgsRouter from "./routes/orgs";
import usersRouter from "./routes/users";
import { checkConfig } from "./util/config";

import { name, version } from "../package.json";
import { authFailsafe, bypassResourceCheck } from "./middleware/authFailsafe";

checkConfig();

const app = new Hono({ strict: false }).basePath(process.env.DA_API_BASE_PATH || "/api/v2.0");
app.use(honoLogger(), createZstdMiddleware({ verbose: true }), prettyJSON(), authFailsafe);
app.use("/*", except("/public/*", decodeUser));

app.get("/public/alive", bypassResourceCheck, c => {
  return c.json({ name, version });
});

app.route("/users", usersRouter);
app.route("/orgs", orgsRouter);

export default app;
