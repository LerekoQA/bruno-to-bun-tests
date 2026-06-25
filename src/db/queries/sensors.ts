import { and, eq, inArray } from "drizzle-orm";
import type { ModelId } from "../../models/common/modelId";
import { SensorHealthStatus } from "../../models/sensorHealth";
import { logger } from "../../util/logger";
import { db } from "../index";
import { defaultReturningSensorColumns, sensors } from "../schemas/sensors";
import { getSensorHealthBySiteIds } from "./timescale/siteHealth";

function querySensorsBySiteIds(siteIds: ModelId[]) {
  return db.select(defaultReturningSensorColumns).from(sensors).where(inArray(sensors.siteId, siteIds));
}

export type SensorListItem = Awaited<ReturnType<typeof querySensorsBySiteIds>>[number];
export type SensorWithHealth = SensorListItem & { health: SensorHealthStatus };

// Sensor list for the given sites. With `includeHealth`, each sensor's live-stream `health` is merged
// in from Timescale (site_health) — a separate DB, so it's merged in code rather than selected as a
// column. A Timescale read failure degrades to `unknown` for every sensor rather than failing the list.
export function getSensorListBySiteIds(siteIds: ModelId[]): Promise<SensorListItem[]>;
export function getSensorListBySiteIds(siteIds: ModelId[], includeHealth: true): Promise<SensorWithHealth[]>;
export function getSensorListBySiteIds(siteIds: ModelId[], includeHealth: boolean): Promise<SensorListItem[] | SensorWithHealth[]>;
export async function getSensorListBySiteIds(siteIds: ModelId[], includeHealth = false): Promise<SensorListItem[] | SensorWithHealth[]> {
  const sensorList = await querySensorsBySiteIds(siteIds);
  if (!includeHealth) {
    return sensorList;
  }

  let healthBySensor: Awaited<ReturnType<typeof getSensorHealthBySiteIds>>;
  try {
    healthBySensor = await getSensorHealthBySiteIds(siteIds);
  } catch (error) {
    logger.error("Failed to fetch sensor health; defaulting all sensors to unknown", error);
    healthBySensor = new Map();
  }

  return sensorList.map(sensor => ({
    ...sensor,
    health: healthBySensor.get(sensor.id) ?? SensorHealthStatus.Unknown,
  }));
}

export async function getSensorById(id: ModelId) {
  const [sensor] = await db
    .select({
      id: sensors.id,
      siteId: sensors.siteId,
      humanName: sensors.humanName,
      sensorIdStr: sensors.sensorIdStr,
    })
    .from(sensors)
    .where(and(eq(sensors.id, id), eq(sensors.enabled, true)))
    .limit(1);
  return sensor ?? null;
}

export async function getSensorsByIds(ids: ModelId[]) {
  if (ids.length === 0) {
    return [];
  }
  return db
    .select({
      id: sensors.id,
      siteId: sensors.siteId,
      humanName: sensors.humanName,
      sensorIdStr: sensors.sensorIdStr,
    })
    .from(sensors)
    .where(and(inArray(sensors.id, ids), eq(sensors.enabled, true)));
}

export async function getSensorsBySensorIdStrs(sensorIdStrs: string[]) {
  if (sensorIdStrs.length === 0) {
    return [];
  }
  return db
    .select({ siteId: sensors.siteId, sensorIdStr: sensors.sensorIdStr })
    .from(sensors)
    .where(inArray(sensors.sensorIdStr, sensorIdStrs));
}

// Sensor display fields by id. Can include disabled sensors so historical events on disabled sensors still resolve.
export async function getSensorNamesByIds(
  ids: ModelId[],
  includeDisabled = false,
): Promise<{ id: ModelId; sensorIdStr: string; humanName: string }[]> {
  if (!ids.length) {
    return [];
  }
  return db
    .select({ id: sensors.id, sensorIdStr: sensors.sensorIdStr, humanName: sensors.humanName })
    .from(sensors)
    .where(and(inArray(sensors.id, ids), includeDisabled ? undefined : eq(sensors.enabled, true)));
}

export async function updateSensorMuteUntil(sensorId: ModelId, muteUntil: Date | null) {
  const [updated] = await db.update(sensors).set({ muteUntil }).where(eq(sensors.id, sensorId)).returning(defaultReturningSensorColumns);
  return updated;
}

export async function updateSiteSensorsMuteUntil(siteId: ModelId, muteUntil: Date | null) {
  return db.update(sensors).set({ muteUntil }).where(eq(sensors.siteId, siteId)).returning({ id: sensors.id });
}
