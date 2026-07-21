import { z } from "@hono/zod-openapi";

import { logger } from "@/util/logger";

import defaultPermissions from "./default-permissions.json";
import { UserRole } from "./userRole.enum";

export enum Permissions {
  Read = "read",
  Create = "create",
  Update = "update",
  Delete = "delete",
  All = "*",
}

export enum Resource {
  User = "user",
  Org = "org",
  Site = "site",
  Sensor = "sensor",
  Event = "event",
  Hub = "hub",
  DynDns = "dyndns",
  JobCard = "job-card",
}

// Some schemas for validating the permissions map
const permissionSchema = z.enum(Permissions);
const resourcePermissionsSchema = z.record(z.enum(Resource), permissionSchema.or(z.array(permissionSchema)).optional());
export const permissionsMapSchema = z.record(z.enum(UserRole), resourcePermissionsSchema.optional());
export type PermissionsMap = z.infer<typeof permissionsMapSchema>;

const defaultPermissionsMap = permissionsMapSchema.parse(defaultPermissions);

logger.info("Loaded permissions map from default permissions file");

export function getResourcePermissions(resource: Resource, roles: UserRole[], permissionsMap = defaultPermissionsMap) {
  const resourcePermissions: Set<Permissions> = new Set<Permissions>();
  for (const role of roles) {
    const rolePermissions = permissionsMap[role]?.[resource];
    if (rolePermissions) {
      // Permissions can be granted as an array of permissions or a single permission
      const permissionsArray = Array.isArray(rolePermissions) ? rolePermissions : [rolePermissions];
      for (const permission of permissionsArray) {
        if (permission === Permissions.All) {
          return new Set([Permissions.Read, Permissions.Create, Permissions.Update, Permissions.Delete]);
        }
        // Read permission is implicitly granted for create, update and delete
        if (permission === Permissions.Create || permission === Permissions.Update || permission === Permissions.Delete) {
          resourcePermissions.add(Permissions.Read);
        }
        resourcePermissions.add(permission);
      }
    }
  }
  return resourcePermissions;
}
