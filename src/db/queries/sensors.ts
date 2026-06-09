import { and, eq, inArray } from "drizzle-orm";
import type { ModelId } from "../../models/common/modelId";
import { db } from "../index";
import { defaultReturningSensorColumns, sensors } from "../schemas/sensors";

export async function getSensorListBySiteIds(siteIds: ModelId[]) {
  return db.select(defaultReturningSensorColumns).from(sensors).where(inArray(sensors.siteId, siteIds));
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

export async function updateSensorMuteUntil(sensorId: ModelId, muteUntil: Date | null) {
  const [updated] = await db.update(sensors).set({ muteUntil }).where(eq(sensors.id, sensorId)).returning(defaultReturningSensorColumns);
  return updated;
}

export async function updateSiteSensorsMuteUntil(siteId: ModelId, muteUntil: Date | null) {
  return db.update(sensors).set({ muteUntil }).where(eq(sensors.siteId, siteId)).returning({ id: sensors.id });
}
