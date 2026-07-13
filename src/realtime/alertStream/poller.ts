import * as Sentry from "@sentry/bun";
import type { RedisClient } from "bun";
import { type AlertChangeRow, ChangeFeed, classifyFeed, fetchAlertChangesSince } from "../../db/queries/timescale/alert";
import { redis } from "../../util/cache";
import { logger as baseLogger } from "../../util/logger";
import { DEDUP_TTL_SECONDS, OVERLAP_WINDOW_MS, POLL_INTERVAL_MS, STREAM_KEY, STREAM_MAX_LEN } from "./config";
import { dedupKey, toStreamAlertRow } from "./streamPayload";

const logger = baseLogger.child({ label: "ALERT-POLLER" });

// Phase 1: SET NX per change (fleet-wide dedup). Phase 2: XADD only the survivors. Returns # pushed.
// Typed to the slice of Bun's RedisClient we use so tests can pass a stub.
export async function pushChanges(rows: AlertChangeRow[], client: Pick<RedisClient, "send"> = redis): Promise<AlertChangeRow[]> {
  if (!rows.length) {
    return [];
  }
  // allSettled so one Redis hiccup doesn't abandon the rest of the batch.
  const dedupResults = await Promise.allSettled(
    rows.map(r => client.send("SET", [dedupKey(r), "1", "EX", String(DEDUP_TTL_SECONDS), "NX"])),
  );
  const fresh = rows.filter((_, i) => {
    const result = dedupResults[i];
    return result !== undefined && result.status === "fulfilled" && result.value === "OK";
  });
  if (!fresh.length) {
    return [];
  }
  // XADD the claimed changes; if one fails, release its dedup claim (DEL) so a later poll can re-claim
  // and re-publish — otherwise the 60s SET NX key would suppress that change for the whole TTL.
  const adds = await Promise.allSettled(
    fresh.map(r =>
      client.send("XADD", [STREAM_KEY, "MAXLEN", "~", String(STREAM_MAX_LEN), "*", "data", JSON.stringify(toStreamAlertRow(r))]),
    ),
  );
  const failed = fresh.filter((_, i) => adds[i]?.status === "rejected");
  if (failed.length) {
    await Promise.allSettled(failed.map(r => client.send("DEL", [dedupKey(r)])));
    logger.warn(`XADD failed for ${failed.length} change(s); released their dedup claims for retry`);
  }
  return fresh.filter((_, i) => adds[i]?.status === "fulfilled");
}

// Per-feed breakdown + affected sites of the pushed changes, for the poll debug line. The feed is
// derived from each row's fields (classifyFeed), not stored on it.
export function summarizePushed(rows: AlertChangeRow[]): string {
  const counts: Record<ChangeFeed, number> = {
    [ChangeFeed.Created]: 0,
    [ChangeFeed.Reviewed]: 0,
    [ChangeFeed.Flagged]: 0,
    [ChangeFeed.Updated]: 0,
  };
  const sites = new Set<number>();
  for (const r of rows) {
    sites.add(r.siteId);
    counts[classifyFeed(r)]++;
  }
  return `created=${counts.created} reviewed=${counts.reviewed} flagged=${counts.flagged} updated=${counts.updated} | sites: ${[...sites].join(", ")}`;
}

export function startAlertPoller(): { stop: () => void } {
  let running = true;
  let lastCheck = new Date();

  async function pollLoop() {
    while (running) {
      const start = Date.now();
      try {
        const since = new Date(lastCheck.getTime() - OVERLAP_WINDOW_MS);
        const changes = await fetchAlertChangesSince(since);
        const pushed = await pushChanges(changes);
        if (pushed.length > 0) {
          logger.debug(`pushed ${pushed.length}/${changes.length}: ${summarizePushed(pushed)}`);
        }
        // Advance the watermark to the poll START, not post-query now(): folding the query duration
        // into the watermark would skip rows that committed while a poll ran longer than the overlap.
        lastCheck = new Date(start);
      } catch (err) {
        logger.error("Poll error:", err);
        Sentry.captureException(err);
      }
      const remaining = POLL_INTERVAL_MS - (Date.now() - start);
      if (remaining > 0) {
        await Bun.sleep(remaining);
      }
    }
  }

  pollLoop().catch(err => {
    logger.error("Fatal poller error; loop exited", err);
    Sentry.captureException(err);
  });
  logger.info("Alert poller started");
  return {
    stop() {
      running = false;
      logger.info("Alert poller stopping");
    },
  };
}
