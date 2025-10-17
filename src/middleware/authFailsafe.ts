import { createMiddleware } from "hono/factory";
import { logger as baseLogger } from "../util/logger";
import type { ValidatedContext, ValidatedVariables } from "./decodeUser";

const logger = baseLogger.child({ label: "AUTH-FAILSAFE" });

// Failsafe middleware to ensure that a resource check has run and passed. This should never be reached if resource checks have been implemented correctly
export const authFailsafe = createMiddleware<{ Variables: ValidatedVariables }>(async (c, next) => {
  // Failsafe check happens after everything else
  await next();

  // Don't override responses that are already errored out
  if (c.res.status >= 400) {
    return;
  }

  if (!c.var.passedResourceCheck) {
    logger.error(`Resource check failsafe failed: ${c.req.method} ${c.req.path}`);
    c.res = new Response(JSON.stringify({ error: "Unauthorized" }), { headers: { "Content-Type": "application/json" }, status: 401 });
  }
});

// Bypass the resource check for an endpoint (e.g. if it is public or not related to a specific resource)
export const bypassResourceCheck = createMiddleware<{ Variables: ValidatedVariables }>((c, next) => {
  c.set("passedResourceCheck", true);
  return next();
});
