import { and, eq, inArray, sql } from "drizzle-orm";

import type { ModelId } from "@/models/common/modelId";
import type { ExclusionZone } from "@/models/sensorExclusionZones";
import { SensorHealthStatus } from "@/models/sensorHealth";
import { logger } from "@/util/logger";

import { db } from "..";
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

export async function getSensorByEntityId(entityId: string) {
  const [sensor] = await db
    .select({ id: sensors.id, siteId: sensors.siteId })
    .from(sensors)
    .where(and(eq(sensors.entityId, entityId), eq(sensors.enabled, true)))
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

export async function updateSensorMuteUntil(sensorId: ModelId, muteUntil: Date | null, muteReason?: string) {
  const [updated] = await db
    .update(sensors)
    .set({ muteUntil, muteReason: muteUntil ? (muteReason ?? null) : null })
    .where(eq(sensors.id, sensorId))
    .returning(defaultReturningSensorColumns);
  return updated;
}

export async function updateSiteSensorsMuteUntil(siteId: ModelId, muteUntil: Date | null, muteReason?: string) {
  return db
    .update(sensors)
    .set({ muteUntil, muteReason: muteUntil ? (muteReason ?? null) : null })
    .where(eq(sensors.siteId, siteId))
    .returning({ id: sensors.id, sensorIdStr: sensors.sensorIdStr, humanName: sensors.humanName });
}

// Matches the legacy stringified format management_rest_server/DeepAPI already reads/writes.
function encodeExclusionZones(zones: ExclusionZone[]): string {
  const polygons = zones.map(zone => `[${zone.points.map(p => `(${p.x},${p.y})`).join(",")}]`);
  return `[${polygons.join(",")}]`;
}

// config is the raw jsonb column value.
export function decodeExclusionZones(config: unknown): ExclusionZone[] {
  const raw = config != null && typeof config === "object" ? (config as Record<string, unknown>).motion_exclusion_zones : undefined;
  if (typeof raw !== "string") {
    return [];
  }
  const polygonStrings = raw.match(/\[[^[\]]*\]/g) ?? [];
  return polygonStrings
    .map(polygon => ({
      points: [...polygon.matchAll(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g)].map(m => ({
        x: Number(m[1]),
        y: Number(m[2]),
      })),
    }))
    .filter(zone => zone.points.length >= 3);
}

export async function getSensorTalkbackState(sensorId: ModelId) {
  const [sensor] = await db
    .select({
      siteId: sensors.siteId,
      talkbackCapable: defaultReturningSensorColumns.talkbackCapable,
    })
    .from(sensors)
    .where(and(eq(sensors.id, sensorId), eq(sensors.enabled, true)))
    .limit(1);
  return sensor ?? null;
}

export async function setSensorTalkbackEnabled(sensorId: ModelId, enabled: boolean) {
  const [updated] = await db
    .update(sensors)
    .set({ talkbackEnabled: enabled })
    .where(eq(sensors.id, sensorId))
    .returning({ id: sensors.id, talkbackEnabled: sensors.talkbackEnabled });
  return updated;
}

// Merges via jsonb ||, not a replace — config also holds camera credentials.
export async function updateSensorExclusionZones(sensorId: ModelId, zones: ExclusionZone[]) {
  const motionExclusionZones = encodeExclusionZones(zones);
  const [updated] = await db
    .update(sensors)
    .set({
      config: sql`coalesce(${sensors.config}, '{}'::jsonb) || ${JSON.stringify({ motion_exclusion_zones: motionExclusionZones })}::jsonb`,
    })
    .where(eq(sensors.id, sensorId))
    .returning({ id: sensors.id, config: sensors.config });
  return updated;
}
