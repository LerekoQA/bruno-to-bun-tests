import { withAlertTrackIdFallback } from "../elastic/alert";
import { VmsAlertListItemSchema, type VmsStreamAlert } from "../models/elastic/alert";
import { getAlertImageUrl } from "../s3";
import { buildAlertThumbnailUrl } from "../util/alertThumbnailToken";
import { createRedisClient } from "../util/cache";
import { logger as baseLogger } from "../util/logger";
import { STREAM_KEY, XREAD_BLOCK_MS } from "./config";
import type { EventBus } from "./eventBus";

const logger = baseLogger.child({ label: "STREAM-READER" });

export function startStreamReader(bus: EventBus<VmsStreamAlert>): { stop: () => void } {
  const client = createRedisClient();
  let running = true;
  let lastId = "$"; // Only live messages — no replay

  async function readLoop() {
    while (running) {
      try {
        const result = await client.send("XREAD", ["BLOCK", String(XREAD_BLOCK_MS), "STREAMS", STREAM_KEY, lastId]);

        if (!result) {
          continue;
        }

        // Bun's RedisClient returns { streamKey: [[entryId, [field, value, ...]], ...] }
        const entries = (result as Record<string, [string, string[]][]>)[STREAM_KEY];
        if (!entries) {
          logger.debug("No entries parsed from XREAD result");
          continue;
        }

        logger.debug(`Received ${entries.length} new stream entries`);

        for (const [entryId, fields] of entries) {
          // Fields are [field, value, field, value, ...]
          // We only have one field: "data"
          let dataValue: string | undefined;
          if (Array.isArray(fields)) {
            const idx = fields.indexOf("data");
            dataValue = idx !== -1 ? fields[idx + 1] : undefined;
          } else if (typeof (fields as unknown as Map<string, string>)?.get === "function") {
            dataValue = (fields as unknown as Map<string, string>).get("data");
          }
          if (!dataValue) {
            logger.debug(`Skipping entry ${entryId}: no data field. fields type=${typeof fields}, value=${JSON.stringify(fields)}`);
            continue;
          }

          const parsed = VmsAlertListItemSchema.safeParse(withAlertTrackIdFallback(JSON.parse(dataValue) as Record<string, unknown>));
          if (!parsed.success) {
            logger.warn(`Skipping invalid alert in entry ${entryId}: ${parsed.error.message}`);
            lastId = entryId;
            continue;
          }
          // Skip per-alert signing/URL-building/publish when nobody is listening
          // for this siteId — eliminates wasted work while VMS isn't in use.
          if (!bus.hasSubscribers(parsed.data.siteId)) {
            lastId = entryId;
            continue;
          }
          const { filePath, vaFilename, s3Bucket, ...rest } = parsed.data;
          const alert = {
            ...rest,
            thumbnailUrl: await buildAlertThumbnailUrl(filePath, vaFilename, s3Bucket),
            imageUrl: getAlertImageUrl(filePath, vaFilename, s3Bucket),
          };
          const delayMs = Date.now() - alert.created;
          logger.debug("Publishing alert", { trackId: alert.trackId, siteId: alert.siteId, elasticDelayMs: delayMs });
          bus.publish(alert);
          lastId = entryId;
        }
      } catch (err) {
        if (!running) {
          break;
        }
        logger.error("Stream read error:", err);
        await Bun.sleep(1000);
      }
    }
  }

  readLoop();
  logger.info("Stream reader started");

  return {
    stop() {
      running = false;
      client.close();
      logger.info("Stream reader stopping");
    },
  };
}
