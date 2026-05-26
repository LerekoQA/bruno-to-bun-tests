import { RedisClient } from "bun";

import { logger as baseLogger } from "../util/logger";
import { FIVE_MINUTES } from "./time";

const logger = baseLogger.child({ label: "REDIS-CACHE" });

export const DEFAULT_CACHE_TTL = FIVE_MINUTES;
export const DEFAULT_CACHE_PREFIX = "management-rest-v2";

export function createRedisClient() {
  let url: string | undefined;
  if (process.env.DA_REDIS_CONNECTION_STRING) {
    url = process.env.DA_REDIS_CONNECTION_STRING;
  } else if (process.env.DA_REDIS_HOST) {
    url = `redis://${process.env.DA_REDIS_HOST}:${process.env.DA_REDIS_PORT || 6379}`;
  } else {
    logger.info("Reverting to default Redis/Valkey connection");
  }
  return new RedisClient(url);
}

export const redis = createRedisClient();

// Very simple redis-backed cache wrapper, might want to use something more complex (cachable, bentocache) in the future

export async function checkCacheOrQuery<T>(cacheKey: string, factory: () => Promise<T>, ttl = DEFAULT_CACHE_TTL, binary = false) {
  try {
    // Get a buffer initially, and convert it to JSON if needed
    const cached = await redis.getBuffer(cacheKey);
    if (cached) {
      if (binary) {
        return cached as T;
      }
      // Note that this doesn't perform any runtime validation
      return JSON.parse(cached.toString()) as T;
    }
    logger.debug(`Redis cache miss for ${cacheKey}`);
  } catch (error) {
    logger.error("Redis cache get error:", error);
  }

  // Perform the factory callback and cache the result
  const result = await factory();

  try {
    if (binary) {
      // bun's redis.send takes string args only, so binary payloads keep the
      // two-step set + expire path (auto-pipelined by bun).
      await redis.set(cacheKey, result as Uint8Array);
      await redis.expire(cacheKey, ttl);
    } else {
      await redis.send("SET", [cacheKey, JSON.stringify(result), "EX", String(ttl)]);
    }
  } catch (error) {
    logger.error("Redis cache set error:", error);
  }

  return result;
}

// Invalidate a given cache key and returns the number of keys deleted
export async function invalidateCache(cacheKey: string) {
  try {
    return await redis.del(cacheKey);
  } catch (error) {
    logger.error("Redis cache invalidate error:", error);
    return 0;
  }
}

export async function pushToExportQueue(queueEnv: string | undefined, queueLabel: string, alertId: string) {
  if (!queueEnv) {
    throw new Error(`${queueLabel} export queue not configured`);
  }
  await redis.lpush(queueEnv, alertId);
}
