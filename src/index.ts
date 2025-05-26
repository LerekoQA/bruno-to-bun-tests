import { Hono } from "hono";
import { except } from "hono/combine";
import { prettyJSON } from "hono/pretty-json";
import { name, version } from "../package.json";
import { decodeUser } from "./middleware/decodeUser";
import { createZstdMiddleware } from "./middleware/zstd";
import usersRouter from "./routes/users";
import { checkConfig } from "./util/config";

checkConfig();
const BASE_PATH = process.env.DA_API_BASE_PATH || "/api/v2.0";

const app = new Hono({ strict: false });

app.use(createZstdMiddleware({ verbose: true }), prettyJSON());

app.use(`${BASE_PATH}/*`, except(`${BASE_PATH}/public/*`, decodeUser));

app.get(`${BASE_PATH}/public/alive`, c => {
  return c.json({ name, version });
});

app.route(`${BASE_PATH}/users`, usersRouter);

export default app;
