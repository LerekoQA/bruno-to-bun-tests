import { createMiddleware } from "hono/factory";

import { getResourcePermissions, type Permissions, type Resource } from "../models/user/permissions";
import type { UserRole } from "../models/user/userRole.enum";
import { logger as baseLogger } from "../util/logger";
import type { ValidatedVariables } from "./decodeUser";

const permissionLogger = baseLogger.child({ label: "PERMISSION-GUARD" });

type RequirementsPair = [Resource, Permissions];

export function checkPermissions(requirements: RequirementsPair | RequirementsPair[], bypassForSelf = false) {
  return createMiddleware<{ Variables: ValidatedVariables }>(async (c, next) => {
    const { user, claims } = c.var;

    if (bypassForSelf) {
      // @ts-expect-error because Hono can't infer the validated query parameters correctly
      const targetUserId = c.req.valid?.("param")?.userId;
      if (targetUserId === user.userId) {
        return next();
      }
    }

    const { success, resource } = testPermissions(requirements, claims.roles);
    if (!success) {
      permissionLogger.warn(`User ${user.userId} failed permission guard for resource ${resource}`);
      return c.json({ error: "Unauthorized" }, 401);
    }

    return next();
  });
}

export function testPermissions(requirements: RequirementsPair | RequirementsPair[], roles: UserRole[]) {
  // Check if requirements is an array of RequirementsPair (array of arrays), otherwise wrap in array
  const isRequirementsArray = Array.isArray(requirements[0]);
  const entries: RequirementsPair[] = isRequirementsArray ? (requirements as RequirementsPair[]) : [requirements as RequirementsPair];

  for (const entry of entries) {
    const [resource, requirement] = entry;
    const permissions = getResourcePermissions(resource, roles);
    if (!permissions.has(requirement)) {
      return { success: false, resource };
    }
  }
  return { success: true };
}
