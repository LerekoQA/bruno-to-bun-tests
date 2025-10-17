import { eq } from "drizzle-orm";
import type { ModelId } from "../../models/common/modelId";
import { redis } from "../../util/cache";
import { ONE_DAY } from "../../util/time";
import { db } from "../index";
import { users } from "../schemas/users";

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
