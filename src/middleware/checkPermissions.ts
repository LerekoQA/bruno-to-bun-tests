import { createMiddleware } from "hono/factory";

import { type Permissions, type Resource, getResourcePermissions } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";
import type { ValidatedVariables } from "./decodeUser";

const permissionLogger = baseLogger.child({ label: "PERMISSION-GUARD" });

export function checkPermissions(...requirements: [Resource, Permissions][]) {
  return createMiddleware<{ Variables: ValidatedVariables }>(async (c, next) => {
    const { user, claims } = c.var;

    for (const entry of requirements) {
      const [resource, requirement] = entry;
      const permissions = getResourcePermissions(resource, claims.roles);
      if (!permissions.has(requirement)) {
        permissionLogger.warn(`User ${user.userId} failed permission guard for resource ${resource}`);
        return c.json({ error: "Unauthorized" }, 401);
      }
    }

    return next();
  });
}
