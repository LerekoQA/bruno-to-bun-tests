import { Hono } from "hono";
import { decode, sign, verify } from 'hono/jwt'

const app = new Hono();

app.get("/", c => {
  return c.text("Hello Hono!");
});

export default app;
