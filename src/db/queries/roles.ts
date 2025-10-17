import { and, arrayOverlaps, eq, inArray } from "drizzle-orm";

import { ROOT_ORG_ID } from "../../guards/orgAccess";
import type { ModelId } from "../../models/common/modelId";
import type { RoleMap } from "../../models/user/roleMap.model";
import type { UserRole } from "../../models/user/userRole.enum";
import { DEFAULT_CACHE_PREFIX, checkCacheOrQuery } from "../../util/cache";
import { db } from "../index";
import { orgs } from "../schemas/orgs";
import { roles } from "../schemas/roles";
import { userOrgRoles } from "../schemas/userOrgRoles";

export async function getRoleIdMapping() {
  const cacheKey = `${DEFAULT_CACHE_PREFIX}:roles-map`;

  return checkCacheOrQuery(cacheKey, async () => {
    const roleQuery = await db.query.roles.findMany({ columns: { id: true, role: true } });

    return roleQuery.reduce(
      (acc, role) => {
        acc[role.role as UserRole] = role.id;
        return acc;
      },
      {} as Record<UserRole, number>,
    );
  });
}

export async function getRoleList(userId: ModelId, orgId: ModelId) {
  const roleQuery = await db
    .select({ role: roles.role })
    .from(userOrgRoles)
    .leftJoin(roles, eq(roles.id, userOrgRoles.roleId))
    .where(and(eq(userOrgRoles.userId, userId), eq(userOrgRoles.orgId, orgId)));

  if (!roleQuery?.length) {
    return undefined;
  }

  return roleQuery.map(r => r.role as UserRole);
}

// Get a map of orgId to role names for a given user
export async function getRoleMap(userId: ModelId, topLevelOrgId: ModelId) {
  const conditions = [eq(userOrgRoles.userId, userId)];

  if (topLevelOrgId !== ROOT_ORG_ID) {
    conditions.push(arrayOverlaps(orgs.orgTree, [topLevelOrgId]));
  }

  const roleQuery = await db
    .select({ orgId: userOrgRoles.orgId, role: roles.role })
    .from(userOrgRoles)
    .leftJoin(orgs, eq(orgs.id, userOrgRoles.orgId))
    .leftJoin(roles, eq(roles.id, userOrgRoles.roleId))
    .where(and(...conditions));

  if (!roleQuery?.length) {
    return undefined;
  }

  const roleMap = new Map<ModelId, Set<UserRole>>();

  for (const entry of roleQuery) {
    let existingRoles = roleMap.get(entry.orgId);
    if (!existingRoles) {
      existingRoles = new Set<UserRole>();
      roleMap.set(entry.orgId, existingRoles);
    }
    existingRoles.add(entry.role as UserRole);
  }

  // Convert to a serializable object
  const roleMapObj: RoleMap = {};
  for (const [orgId, roleSet] of roleMap.entries()) {
    roleMapObj[orgId] = Array.from(roleSet);
  }
  return roleMapObj;
}

// Remove all roles for a single user and org combo
export function removeUserOrgRoles(userId: ModelId, orgId: ModelId) {
  return db
    .delete(userOrgRoles)
    .where(and(eq(userOrgRoles.userId, userId), eq(userOrgRoles.orgId, orgId)))
    .returning({ roleId: userOrgRoles.roleId });
}

// Move all roles for a single user and org combo to a new org
export function moveUserOrgRoles(userId: ModelId, sourceOrgId: ModelId, destinationOrgId: ModelId) {
  return db
    .update(userOrgRoles)
    .set({ orgId: destinationOrgId })
    .where(and(eq(userOrgRoles.userId, userId), eq(userOrgRoles.orgId, sourceOrgId)))
    .returning({ roleId: userOrgRoles.roleId });
}

// Update roles for a single user and org combo
export async function updateOrgRoles(userId: ModelId, orgId: ModelId, rolesToRemove: UserRole[], rolesToAdd: UserRole[]) {
  const roleMapping = await getRoleIdMapping();

  // Get role IDs to add and remove, filtering out any that might not be defined in the UserRole enum
  const roleIdsToRemove = rolesToRemove.map(r => roleMapping[r]).filter(r => !!r);
  const roleIdsToAdd = rolesToAdd.map(r => roleMapping[r]).filter(r => !!r);

  return db.transaction(async tx => {
    const removedEntries = rolesToRemove.length
      ? await tx
          .delete(userOrgRoles)
          .where(and(eq(userOrgRoles.userId, userId), eq(userOrgRoles.orgId, orgId), inArray(userOrgRoles.roleId, roleIdsToRemove)))
          .returning({ id: userOrgRoles.id })
      : [];
    const addedEntries = rolesToAdd.length
      ? await tx
          .insert(userOrgRoles)
          .values(roleIdsToAdd.map(roleId => ({ userId, orgId, roleId })))
          .returning({ id: userOrgRoles.id })
      : [];
    return { removedEntries: removedEntries.map(e => e.id), addedEntries: addedEntries.map(e => e.id) };
  });
}
