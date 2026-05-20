import { and, eq, inArray } from "drizzle-orm";
import type { ModelId } from "../../models/common/modelId";
import { db } from "../index";
import { defaultReturningSensorColumns, sensors } from "../schemas/sensors";

export async function getSensorListBySiteIds(siteIds: ModelId[]) {
  return db.select(defaultReturningSensorColumns).from(sensors).where(inArray(sensors.siteId, siteIds));
}

export async function getSensorByIdStr(sensorIdStr: string) {
  const [sensor] = await db
    .select({
      id: sensors.id,
      siteId: sensors.siteId,
      humanName: sensors.humanName,
      sensorIdStr: sensors.sensorIdStr,
    })
    .from(sensors)
    .where(and(eq(sensors.sensorIdStr, sensorIdStr), eq(sensors.enabled, true)))
    .limit(1);
  return sensor ?? null;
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

export async function updateSensorMuteUntil(sensorId: ModelId, muteUntil: Date | null) {
  const [updated] = await db.update(sensors).set({ muteUntil }).where(eq(sensors.id, sensorId)).returning(defaultReturningSensorColumns);
  return updated;
}
