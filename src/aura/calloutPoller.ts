import * as Sentry from "@sentry/bun";
import { getOpenAuraCallouts, type OpenAuraCallout } from "../db/queries/timescale/alert";
import { getAlertIndexesByIds, updateAlertAuraCallout } from "../elastic/alert";
import type { ModelId } from "../models/common/modelId";
import { redis } from "../util/cache";
import { positiveEnv } from "../util/config";
import { logger as baseLogger } from "../util/logger";
import { ONE_DAY_MS } from "../util/time";
import { auraStatusReviewLog } from "./calloutStatus";
import { getAuraClient } from "./index";

const logger = baseLogger.child({ label: "AURA-POLLER" });

const POLL_INTERVAL_MS = positiveEnv("DA_AURA_POLL_INTERVAL_MS", 5000);
// Keeps the scan inside uncompressed chunks (alert compresses after 7 days); open callouts are short-lived.
const LOOKBACK_MS = positiveEnv("DA_AURA_CALLOUT_LOOKBACK_DAYS", 7) * ONE_DAY_MS;
// One container polls Aura per cycle (external, rate-limited); the lock TTL ~ the interval, so another
// container can take over next cycle. An occasional overlapping poll just rewrites the same change.
const LEADER_LOCK_KEY = "aura:callout:poller:lock";

interface StatusChange {
  id: string;
  tag: string;
  oldStatus: string | null;
  newStatus: string;
}

// Failing sites/callouts back off exponentially (1min doubling to a 1h cap). A callout deleted on
// Aura's side would otherwise burn a rate-limited API call every cycle for the whole lookback window.
const BACKOFF_BASE_MS = 60_000;
const BACKOFF_CAP_MS = 60 * 60_000;
const backoff = new Map<string, { failures: number; retryAt: number }>();

function inBackoff(key: string): boolean {
  const entry = backoff.get(key);
  return entry !== undefined && Date.now() < entry.retryAt;
}

function recordFailure(key: string): void {
  const failures = (backoff.get(key)?.failures ?? 0) + 1;
  backoff.set(key, { failures, retryAt: Date.now() + Math.min(BACKOFF_BASE_MS * 2 ** (failures - 1), BACKOFF_CAP_MS) });
}

function pruneBackoff(open: OpenAuraCallout[]): void {
  const live = new Set(open.flatMap(c => [`tag:${c.auraCalloutTag}`, `site:${c.siteId}`]));
  for (const key of backoff.keys()) {
    if (!live.has(key)) {
      backoff.delete(key);
    }
  }
}

// Sequential within a site (Aura is rate-limited); a failed lookup is skipped so it can't stall the rest.
async function fetchSiteChanges(siteId: ModelId, callouts: OpenAuraCallout[]): Promise<StatusChange[]> {
  const siteKey = `site:${siteId}`;
  if (inBackoff(siteKey)) {
    return [];
  }
  const client = await getAuraClient(siteId).catch(err => {
    logger.error(`failed building aura client for site ${siteId}; skipping its ${callouts.length} callout(s)`, err);
    recordFailure(siteKey);
    return null;
  });
  if (!client) {
    return [];
  }
  backoff.delete(siteKey);

  const changes: StatusChange[] = [];
  for (const c of callouts) {
    const tagKey = `tag:${c.auraCalloutTag}`;
    if (inBackoff(tagKey)) {
      continue;
    }
    try {
      const callout = await client.getCallout(c.auraCalloutTag);
      backoff.delete(tagKey);
      if (callout.status && callout.status !== c.auraCalloutStatus) {
        changes.push({ id: c.id, tag: c.auraCalloutTag, oldStatus: c.auraCalloutStatus, newStatus: callout.status });
      }
    } catch (err) {
      logger.warn(`getCallout failed for alert ${c.id} (tag ${c.auraCalloutTag})`, err);
      recordFailure(tagKey);
    }
  }
  return changes;
}

async function fetchStatusChanges(open: OpenAuraCallout[]): Promise<StatusChange[]> {
  const groups = [...Map.groupBy(open, c => c.siteId)];
  const changes = await Promise.all(groups.map(([siteId, callouts]) => fetchSiteChanges(siteId, callouts)));
  return changes.flat();
}

// updateAlertAuraCallout writes ES (status + review log) and bumps the Timescale row's last_updated,
// so the change rides the live-alert WS feed. The ES backing index isn't on the Timescale row.
async function persistStatusChanges(changes: StatusChange[]): Promise<void> {
  const indexById = await getAlertIndexesByIds(changes.map(c => c.id));
  await Promise.all(
    changes.map(async ch => {
      const index = indexById.get(ch.id);
      if (!index) {
        logger.warn(`no ES index for changed alert ${ch.id}; skipping status write`);
        return;
      }
      try {
        await updateAlertAuraCallout(
          ch.id,
          index,
          { auraCalloutStatus: ch.newStatus },
          { username: "AURA", content: auraStatusReviewLog(ch.tag, ch.newStatus, ch.oldStatus) },
          // No reader waits on this write; the change reaches clients via the Timescale feed.
          { refresh: false },
        );
      } catch (err) {
        logger.error(`failed updating aura status for alert ${ch.id} (-> ${ch.newStatus})`, err);
      }
    }),
  );
}

export async function pollAuraCalloutStatuses(): Promise<number> {
  const open = await getOpenAuraCallouts(LOOKBACK_MS);
  pruneBackoff(open);
  if (!open.length) {
    return 0;
  }
  const changes = await fetchStatusChanges(open);
  if (!changes.length) {
    return 0;
  }
  await persistStatusChanges(changes);
  logger.debug(`updated ${changes.length}/${open.length} aura callout status(es)`);
  return changes.length;
}

export function startAuraCalloutPoller(): { stop: () => void } {
  let running = true;

  async function pollLoop() {
    while (running) {
      const start = Date.now();
      try {
        const acquired = await redis.send("SET", [LEADER_LOCK_KEY, "1", "NX", "PX", String(POLL_INTERVAL_MS)]);
        if (acquired === "OK") {
          await pollAuraCalloutStatuses();
        }
      } catch (err) {
        logger.error("Aura poll error:", err);
        Sentry.captureException(err);
      }
      const remaining = POLL_INTERVAL_MS - (Date.now() - start);
      if (remaining > 0) {
        await Bun.sleep(remaining);
      }
    }
  }

  pollLoop().catch(err => {
    logger.error("Fatal aura poller error; loop exited", err);
    Sentry.captureException(err);
  });
  logger.info(`Aura callout poller started (interval=${POLL_INTERVAL_MS}ms, lookback=${LOOKBACK_MS / ONE_DAY_MS}d)`);
  return {
    stop() {
      running = false;
      logger.info("Aura callout poller stopping");
    },
  };
}
