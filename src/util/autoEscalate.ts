import type { RedisClient } from "bun";

import type { ModelId } from "../models/common/modelId";
import { redis } from "./cache";
import { positiveEnv } from "./config";
import { logger as baseLogger } from "./logger";

const logger = baseLogger.child({ label: "AUTO-ESCALATE" });

const autoEscalateTtlSeconds = positiveEnv("DA_AUTO_ESCALATE_TTL", 3600);

const FLAG_VALUE = "1";
export const autoEscalateKey = (siteId: ModelId) => `auto_escalate:site:${siteId}`;

export async function setAutoEscalateFlag(siteId: ModelId): Promise<Date> {
  const expiresAt = new Date(Date.now() + autoEscalateTtlSeconds * 1000);
  await redis.set(autoEscalateKey(siteId), FLAG_VALUE, "EX", autoEscalateTtlSeconds);
  return expiresAt;
}

export async function clearAutoEscalateFlag(siteId: ModelId): Promise<void> {
  await redis.del(autoEscalateKey(siteId));
}

// Expiry per site from each key's TTL; no active flag (PTTL <= 0) is omitted. Redis errors degrade
// to an empty map so the site list never fails on cache issues.
export async function getAutoEscalatedUntil(siteIds: ModelId[], client: Pick<RedisClient, "pttl"> = redis): Promise<Map<ModelId, Date>> {
  const result = new Map<ModelId, Date>();
  if (siteIds.length === 0) {
    return result;
  }
  try {
    const now = Date.now();
    // Bun pipelines all of these requests automatically.
    const ttls = await Promise.all(siteIds.map(id => client.pttl(autoEscalateKey(id))));
    for (const [i, siteId] of siteIds.entries()) {
      const pttl = ttls[i];
      if (pttl !== undefined && pttl > 0) {
        result.set(siteId, new Date(now + pttl));
      }
    }
  } catch (err) {
    logger.error("Failed to read auto-escalate flags", err);
  }
  return result;
}
