import { eq, inArray } from "drizzle-orm";
import type { ModelId } from "../../models/common/modelId";
import { db } from "../index";
import { defaultReturningSensorColumns, sensors } from "../schemas/sensors";

export async function getSensorListBySiteIds(siteIds: ModelId[]) {
  return db.select(defaultReturningSensorColumns).from(sensors).where(inArray(sensors.siteId, siteIds));
}

export async function updateSensorMuteUntil(sensorId: ModelId, muteUntil: Date | null) {
  const [updated] = await db.update(sensors).set({ muteUntil }).where(eq(sensors.id, sensorId)).returning(defaultReturningSensorColumns);
  return updated;
}
