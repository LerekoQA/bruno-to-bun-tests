import * as Sentry from "@sentry/bun";
import { createMiddleware } from "hono/factory";

// Sentry's OTel-based Hono auto-instrumentation doesn't reliably attach under Bun, so route-pattern
// transaction names (e.g. "GET /users/:id" instead of the raw URL) need to be set manually here.
export const sentryRouteName = createMiddleware(async (c, next) => {
  await next();
  Sentry.getIsolationScope().setTransactionName(`${c.req.method} ${c.req.routePath}`);
});
