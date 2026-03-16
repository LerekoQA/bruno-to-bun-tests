import type { VmsAlertListItem } from "../models/elastic/alert";
import { redis } from "../util/cache";
import { DEDUP_TTL_SECONDS, STREAM_KEY, STREAM_MAX_LEN } from "./config";

export async function pushAlerts(alerts: VmsAlertListItem[]): Promise<VmsAlertListItem[]> {
  if (!alerts.length) {
    return [];
  }

  // Phase 1: dedup check — SET NX returns "OK" if key was newly set
  const dedupResults = await Promise.all(
    alerts.map(a => redis.send("SET", [`seen:${a.trackId}`, "1", "EX", String(DEDUP_TTL_SECONDS), "NX"])),
  );

  // Phase 2: XADD only for alerts that passed dedup
  const newAlerts = alerts.filter((_, i) => dedupResults[i] === "OK");
  if (!newAlerts.length) {
    return [];
  }

  await Promise.all(
    newAlerts.map(a => redis.send("XADD", [STREAM_KEY, "MAXLEN", "~", String(STREAM_MAX_LEN), "*", "data", JSON.stringify(a)])),
  );

  return newAlerts;
}
