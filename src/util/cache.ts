import { z } from "@hono/zod-openapi";
import { Cluster, Redis } from "ioredis";

import { logger as baseLogger } from "../util/logger";
import { FIVE_MINUTES } from "./time";

const logger = baseLogger.child({ label: "REDIS-CACHE" });

export const DEFAULT_CACHE_TTL = FIVE_MINUTES;
export const DEFAULT_CACHE_PREFIX = "management-rest-v2";

function getRedis() {
  const config = { host: process.env.DA_REDIS_HOST, port: +(process.env.DA_REDIS_PORT || 6379) };
  const useSingleNode = z.stringbool().default(false).parse(process.env.DA_REDIS_SINGLE_NODE);
  if (useSingleNode) {
    return new Redis(config);
  }
  return new Cluster([config]);
}

export const redis = getRedis();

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
    const payload = binary ? Buffer.from(result as Uint8Array) : JSON.stringify(result);
    await redis.set(cacheKey, payload);
    await redis.expire(cacheKey, ttl);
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
