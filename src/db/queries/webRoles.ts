import { and, eq, inArray } from "drizzle-orm";

import type { ModelId } from "../../models/common/modelId";
import type { UserRole } from "../../models/user/userRole.enum";
import { db } from "../index";
import { alertWebUserRole } from "../schemas/alertWebUserRole";
import { roles } from "../schemas/roles";
import { getRoleIdMapping } from "./roles";

// Get a list of web roles for a given user
export async function getWebRoleList(userId: ModelId) {
  const roleQuery = await db
    .select({ role: roles.role })
    .from(alertWebUserRole)
    .leftJoin(roles, eq(roles.id, alertWebUserRole.roleId))
    .where(eq(alertWebUserRole.userId, userId));

  return roleQuery.map(r => r.role as UserRole);
}

// Update web roles for a single user
export async function updateWebRoles(userId: ModelId, rolesToRemove: UserRole[], rolesToAdd: UserRole[]) {
  const roleMapping = await getRoleIdMapping();

  // Get role IDs to add and remove, filtering out any that might not be defined in the UserRole enum
  const roleIdsToRemove = rolesToRemove.map(r => roleMapping[r]).filter(r => !!r);
  const roleIdsToAdd = rolesToAdd.map(r => roleMapping[r]).filter(r => !!r);

  return db.transaction(async tx => {
    const removedEntries = rolesToRemove.length
      ? await tx
          .delete(alertWebUserRole)
          .where(and(eq(alertWebUserRole.userId, userId), inArray(alertWebUserRole.roleId, roleIdsToRemove)))
          .returning({ id: alertWebUserRole.id })
      : [];
    const addedEntries = rolesToAdd.length
      ? await tx
          .insert(alertWebUserRole)
          .values(roleIdsToAdd.map(roleId => ({ userId, roleId })))
          .returning({ id: alertWebUserRole.id })
      : [];
    return { removedEntries: removedEntries.map(e => e.id), addedEntries: addedEntries.map(e => e.id) };
  });
}
