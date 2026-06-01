import { eq } from "drizzle-orm";
import type { ModelId } from "../../models/common/modelId";
import { redis } from "../../util/cache";
import { ONE_DAY } from "../../util/time";
import { db } from "../index";
import { alertWebUserRole } from "../schemas/alertWebUserRole";
import { userOrgRoles } from "../schemas/userOrgRoles";
import { defaultReturningUserColumns, users } from "../schemas/users";

export async function forceLogout(userId: ModelId) {
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { username: true },
  });
  if (!user) {
    throw new Error(`Can't find user with id=${userId}`);
  }
  await redis.set(`force_logout:${user.username}`, `${Date.now()}`, "EX", ONE_DAY);
  return true;
}

export async function userExists(userId: ModelId) {
  const userCount = await db.$count(users, eq(users.id, userId));
  return !!userCount;
}

export async function deleteUserWithRoles(userId: ModelId) {
  await db.transaction(async tx => {
    await tx.delete(userOrgRoles).where(eq(userOrgRoles.userId, userId));
    await tx.delete(alertWebUserRole).where(eq(alertWebUserRole.userId, userId));
    await tx.delete(users).where(eq(users.id, userId));
  });
}

/**
 * Returns user details for the given user id.
 * Additional columns are returned based on the boolean flags
 * - selfColumns: Returns columns that are only visible to the user themselves
 * - restrictedColumns: Returns columns that are only visible to admins
 */
export async function getUserById(userId: ModelId, selfColumns = false, restrictedColumns = false) {
  // Only include meta for self, only include restricted data for admins
  const cols = {
    ...defaultReturningUserColumns,
    ...(selfColumns && { meta: users.meta }),
    ...(restrictedColumns && { totpVerified: users.totpVerified }),
  };

  const [user] = await db.select(cols).from(users).where(eq(users.id, userId)).limit(1);
  return user;
}

/**
 * Returns a minimal user profile (id, username, name) for VMS clients.
 * Deliberately omits contact details and metadata.
 */
export async function getVmsUserProfile(userId: ModelId) {
  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user;
}
