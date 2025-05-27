import { z } from "zod/v4";

import { logger } from "../../util/logger";
import defaultPermissions from "./default-permissions.json";
import { UserRole } from "./user.role";

export enum Permissions {
  Read = "read",
  Write = "write",
  Delete = "delete",
  All = "*",
}

export enum Resource {
  User = "user",
  Org = "org",
  Site = "site",
}

// Some schemas for validating the permissions map
const permissionSchema = z.enum(Permissions);
const resourcePermissionsSchema = z.record(z.enum(Resource), permissionSchema.or(z.array(permissionSchema)).optional());
const permissionsMapSchema = z.record(z.enum(UserRole), resourcePermissionsSchema.optional());
export type PermissionsMap = z.infer<typeof permissionsMapSchema>;

const permissionsMap = permissionsMapSchema.parse(defaultPermissions);
logger.info("Loaded permissions map from default permissions file");

export function getResourcePermissions(resource: Resource, roles: UserRole[]) {
  const resourcePermissions: Set<Permissions> = new Set<Permissions>();
  for (const role of roles) {
    const rolePermissions = permissionsMap[role]?.[resource];
    if (rolePermissions) {
      // Permissions can be granted as an array of permissions or a single permission
      const permissionsArray = Array.isArray(rolePermissions) ? rolePermissions : [rolePermissions];
      for (const permission of permissionsArray) {
        if (permission === Permissions.All) {
          return new Set([Permissions.Read, Permissions.Write, Permissions.Delete]);
        }
        resourcePermissions.add(permission);
      }
    }
  }
  return resourcePermissions;
}
