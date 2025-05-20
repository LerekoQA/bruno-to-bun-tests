import { Hono } from "hono";
import { checkConfig } from "./util/config.ts";
import usersRouter from "./routes/users.ts";
import { prettyJSON } from "hono/pretty-json";

checkConfig();

const app = new Hono();
app.use(prettyJSON());

app.get("/", c => {
  return c.text("Hello Hono!");
});

app.route("/users", usersRouter);

export default app;
