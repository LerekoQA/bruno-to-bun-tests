import { Hono } from "hono";
import { prettyJSON } from "hono/pretty-json";
import { decodeUser } from "./middleware/decodeUser";
import { createZstdMiddleware } from "./middleware/zstd";
import usersRouter from "./routes/users";
import { checkConfig } from "./util/config";

checkConfig();
const app = new Hono({ strict: false });

app.use(createZstdMiddleware({ verbose: true }), prettyJSON());

app.use("/api/v2.0/*", decodeUser);

app.get("/api/v2.0/alive", decodeUser, c => {
  console.log(c.var.user);
  return c.text("Hello Hono!");
});

app.route("/api/v2.0/users", usersRouter);

export default app;
