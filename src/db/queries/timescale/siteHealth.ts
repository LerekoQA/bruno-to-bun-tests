import { and, desc, gte, inArray } from "drizzle-orm";

import type { ModelId } from "../../../models/common/modelId";
import { buildSensorHealthMap, type SensorHealthStatus } from "../../../models/sensorHealth";
import { uuidv7LowerBound } from "../../../util/uuidv7";
import { siteHealth } from "../../schemas/timescale/siteHealth";
import { timescale } from "../../timescale";

// Health checks land ~every minute; a site with nothing in this window contributes no sensor statuses
// (its sensors fall back to `unknown`). Doubles as the chunk-pruning bound (id >= uuidv7LowerBound(now
// - window)) so only recent chunks scan.
const DEFAULT_SITE_HEALTH_WINDOW_MINUTES = 10;
const configuredWindowMinutes = Number(process.env.DA_SITE_HEALTH_WINDOW_MINUTES);
const SITE_HEALTH_WINDOW_MS =
  (Number.isFinite(configuredWindowMinutes) && configuredWindowMinutes > 0 ? configuredWindowMinutes : DEFAULT_SITE_HEALTH_WINDOW_MINUTES) *
  60 *
  1000;

// Per-sensor health for the given sites, derived from the latest site_health doc per site. Returns a
// map keyed by sensorId for O(1) merge into the sensor list.
export async function getSensorHealthBySiteIds(
  siteIds: ModelId[],
  windowMs: number = SITE_HEALTH_WINDOW_MS,
): Promise<Map<ModelId, SensorHealthStatus>> {
  if (!siteIds.length) {
    return new Map();
  }

  const sinceBound = uuidv7LowerBound(Date.now() - windowMs);

  // DISTINCT ON (site_id) + ORDER BY id DESC → the newest doc per site. id is a UUIDv7, so descending
  // id is descending time.
  const rows = await timescale
    .selectDistinctOn([siteHealth.siteId], { siteId: siteHealth.siteId, metrics: siteHealth.metrics })
    .from(siteHealth)
    .where(and(inArray(siteHealth.siteId, siteIds), gte(siteHealth.id, sinceBound)))
    .orderBy(siteHealth.siteId, desc(siteHealth.id));

  return buildSensorHealthMap(rows.map(row => row.metrics));
}
