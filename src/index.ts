import { Hono } from "hono";
import { prettyJSON } from "hono/pretty-json";
import { db } from "./db";
import usersRouter from "./routes/users.ts";
import { checkConfig } from "./util/config.ts";
import { createZstdCompressionMiddleware } from "./util/zstdCompressionMiddleware.ts";

checkConfig();

const app = new Hono();
app.use(createZstdCompressionMiddleware({ verbose: true }), prettyJSON());

app.get("/", c => {
  return c.text("Hello Hono!");
});

app.route("/users", usersRouter);

process.on("beforeExit", code => {
  db.$client.close();
});

export default app;
