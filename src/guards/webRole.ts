import { createMiddleware } from "hono/factory";

import type { VmsValidatedVariables } from "../middleware/decodeVmsUser";
import type { UserRole } from "../models/user/userRole.enum";
import { UserRole as Role } from "../models/user/userRole.enum";

export function hasWebRole(roles: string[], role: UserRole): boolean {
  return roles.includes(role);
}

export const requireWebAlertsRole = createMiddleware<{ Variables: VmsValidatedVariables }>(async (c, next) => {
  const { claims } = c.var;

  if (!hasWebRole(claims.roles, Role.WebAlerts)) {
    return c.json({ errorMessage: `Forbidden: ${Role.WebAlerts} role required` }, 403);
  }

  await next();
});
