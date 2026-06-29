import { redis } from "../cache";

export const REFRESH_TOKEN_PREFIX = "vms_refresh_tokens";
export const REFRESH_TOKEN_USER_PREFIX = "vms_refresh_tokens:user";

export async function storeRefreshToken(userId: number, hash: string, ttlSeconds: number) {
  const tokenKey = `${REFRESH_TOKEN_PREFIX}:${hash}`;
  const userSetKey = `${REFRESH_TOKEN_USER_PREFIX}:${userId}`;

  // Lazy cleanup: remove stale hashes from the user set
  const existingHashes = await redis.smembers(userSetKey);
  if (existingHashes.length > 0) {
    const existChecks = await Promise.all(existingHashes.map(h => redis.exists(`${REFRESH_TOKEN_PREFIX}:${h}`)));
    const staleHashes = existingHashes.filter((_, i) => !existChecks[i]);
    if (staleHashes.length > 0) {
      await redis.srem(userSetKey, ...staleHashes);
    }
  }

  // The token key must get its TTL atomically (SET ... EX) — a crash between a
  // separate SET and EXPIRE would leave a never-expiring refresh token (BAC-169)
  await Promise.all([redis.set(tokenKey, JSON.stringify({ userId }), "EX", ttlSeconds), redis.sadd(userSetKey, hash)]);
  // SADD can't take an inline TTL. If this EXPIRE is missed the set persists,
  // but it only holds hashes that are still validated against their own keys,
  // and stale entries are pruned above
  await redis.expire(userSetKey, ttlSeconds);
}

export async function lookupRefreshToken(hash: string): Promise<{ userId: number } | null> {
  const data = await redis.get(`${REFRESH_TOKEN_PREFIX}:${hash}`);
  if (!data) {
    return null;
  }
  return JSON.parse(data) as { userId: number };
}

export async function revokeRefreshToken(hash: string, userId: number) {
  await Promise.all([redis.del(`${REFRESH_TOKEN_PREFIX}:${hash}`), redis.srem(`${REFRESH_TOKEN_USER_PREFIX}:${userId}`, hash)]);
}

export async function revokeAllRefreshTokens(userId: number) {
  const userSetKey = `${REFRESH_TOKEN_USER_PREFIX}:${userId}`;
  const hashes = await redis.smembers(userSetKey);
  if (hashes.length > 0) {
    await Promise.all(hashes.map(h => redis.del(`${REFRESH_TOKEN_PREFIX}:${h}`)));
  }
  await redis.del(userSetKey);
}
