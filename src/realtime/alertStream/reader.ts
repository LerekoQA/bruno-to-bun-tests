import * as Sentry from "@sentry/bun";
import { buildSensorNameMap } from "../../db/queries/timescale/alert";
import { type StreamAlertRow, StreamAlertRowSchema } from "../../models/realtime/alert.model";
import { ServerEventType } from "../../models/realtime/event.model";
import type { VmsAlert } from "../../models/vms/alert.model";
import { attachAlertImageUrls } from "../../util/alertImageUrls";
import { createRedisClient } from "../../util/cache";
import { logger as baseLogger } from "../../util/logger";
import { siteTopic } from "../topics";
import { MAX_BATCH_ATTEMPTS, STREAM_KEY, XREAD_BLOCK_MS } from "./config";

const logger = baseLogger.child({ label: "ALERT-READER" });

// Just the slice of Bun's Server the reader needs — narrowed so it can be stubbed in tests.
export interface AlertServer {
  subscriberCount(topic: string): number;
  publish(topic: string, data: string): unknown;
}

// Add sensor names + signed image URLs (the expensive, per-instance work) and drop storage fields.
export async function enrichSiteAlerts(rows: StreamAlertRow[]): Promise<VmsAlert[]> {
  const sensorNames = await buildSensorNameMap(rows);
  const withNames = rows.map(r => ({ ...r, sensorHumanName: sensorNames.get(r.sensorId) ?? null }));
  return attachAlertImageUrls(withNames);
}

// Drop rows for sites with no local subscriber, enrich the survivors in a single pass (one sensor-name
// lookup + URL signing for the whole batch, not per site), then publish one event per site. The
// subscriber filter runs before any work, so an all-unsubscribed batch returns without touching the DB.
export async function deliverBatch(
  rows: StreamAlertRow[],
  server: AlertServer,
  enrich: (rows: StreamAlertRow[]) => Promise<VmsAlert[]> = enrichSiteAlerts,
): Promise<void> {
  const subscribed = rows.filter(r => server.subscriberCount(siteTopic(r.siteId)) > 0);
  if (!subscribed.length) {
    return;
  }
  const alerts = await enrich(subscribed);
  for (const [siteId, siteAlerts] of Map.groupBy(alerts, a => a.siteId)) {
    server.publish(siteTopic(siteId), JSON.stringify({ type: ServerEventType.Alert, alerts: siteAlerts }));
    logger.debug("published alerts", { siteId, count: siteAlerts.length });
  }
}

// Deliver each row on its own so one poison alert is dropped + logged instead of wedging the stream
export async function deliverIsolating(
  rows: StreamAlertRow[],
  server: AlertServer,
  deliver: (rows: StreamAlertRow[], server: AlertServer) => Promise<void> = deliverBatch,
): Promise<void> {
  for (const row of rows) {
    try {
      await deliver([row], server);
    } catch (err) {
      logger.error(`Dropping alert id=${row.id} from live stream; delivery failed in isolation`, err);
    }
  }
}

// Pull the one "data" field out of an XREAD entry's flat [field, value, ...] array.
function readDataField(fields: unknown): string | undefined {
  if (Array.isArray(fields)) {
    const idx = fields.indexOf("data");
    return idx !== -1 ? (fields[idx + 1] as string) : undefined;
  }
  if (typeof (fields as Map<string, string>)?.get === "function") {
    return (fields as Map<string, string>).get("data");
  }
  return undefined;
}

export function startAlertReader(server: AlertServer): { stop: () => void } {
  const client = createRedisClient();
  let running = true;
  let lastId = "$"; // live only — no replay
  let deliveryFailures = 0; // consecutive failed deliveries of the current batch

  async function readLoop() {
    while (running) {
      try {
        const result = await client.send("XREAD", ["BLOCK", String(XREAD_BLOCK_MS), "STREAMS", STREAM_KEY, lastId]);
        if (!result) {
          continue;
        }
        const entries = (result as Record<string, [string, string[]][]>)[STREAM_KEY];
        if (!entries) {
          continue;
        }

        const rows: StreamAlertRow[] = [];
        let batchLastId = lastId;
        for (const [entryId, fields] of entries) {
          batchLastId = entryId;
          const data = readDataField(fields);
          if (!data) {
            continue;
          }
          let payload: unknown;
          try {
            payload = JSON.parse(data);
          } catch {
            logger.warn(`Skipping unparseable stream entry ${entryId}`);
            continue;
          }
          const parsed = StreamAlertRowSchema.safeParse(payload);
          if (!parsed.success) {
            logger.warn(`Skipping invalid stream entry ${entryId}: ${parsed.error.message}`);
            continue;
          }
          rows.push(parsed.data);
        }
        // Advance only after delivery. A failure re-reads the same entries (at-least-once; clients dedup
        // by id); after MAX_BATCH_ATTEMPTS, isolate row-by-row so one poison alert can't wedge the stream.
        try {
          await deliverBatch(rows, server);
          deliveryFailures = 0;
        } catch (err) {
          deliveryFailures++;
          if (deliveryFailures < MAX_BATCH_ATTEMPTS) {
            logger.warn(`Batch delivery failed (attempt ${deliveryFailures}/${MAX_BATCH_ATTEMPTS}); retrying`, err);
            await Bun.sleep(1000);
            continue; // re-read from the same cursor; don't advance past undelivered entries
          }
          logger.error(`Batch delivery failed ${deliveryFailures}x; delivering row-by-row to isolate poison alert(s)`, err);
          Sentry.captureException(err);
          await deliverIsolating(rows, server);
          deliveryFailures = 0;
        }
        lastId = batchLastId;
      } catch (err) {
        if (!running) {
          break;
        }
        logger.error("Stream read error:", err);
        Sentry.captureException(err);
        await Bun.sleep(1000);
      }
    }
  }

  readLoop().catch(err => {
    logger.error("Fatal reader error; loop exited", err);
    Sentry.captureException(err);
  });
  logger.info("Alert reader started");
  return {
    stop() {
      running = false;
      client.close();
      logger.info("Alert reader stopping");
    },
  };
}
