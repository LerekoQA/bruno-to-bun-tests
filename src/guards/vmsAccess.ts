import { and, arrayOverlaps, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { hasEnabledWebEndPoint } from "../db/queries/alertEndPoints";
import { sensors } from "../db/schemas/sensors";
import { sites } from "../db/schemas/sites";
import type { ModelId } from "../models/common/modelId";

export async function getAccessibleSiteIds(orgIds: ModelId[]): Promise<ModelId[]> {
  if (!orgIds.length) {
    return [];
  }
  const rows = await db
    .select({ id: sites.id })
    .from(sites)
    .where(and(eq(sites.enabled, true), arrayOverlaps(sites.orgTree, orgIds), hasEnabledWebEndPoint));
  return rows.map(r => r.id);
}

export async function canVmsAccessSites(siteIds: ModelId[], orgIds: ModelId[]): Promise<boolean> {
  if (!siteIds.length) {
    return true;
  }
  if (!orgIds.length) {
    return false;
  }
  const rows = await db
    .select({ id: sites.id })
    .from(sites)
    .where(and(eq(sites.enabled, true), inArray(sites.id, siteIds), arrayOverlaps(sites.orgTree, orgIds), hasEnabledWebEndPoint));
  return rows.length === siteIds.length;
}

export async function canVmsAccessSensor(sensorId: ModelId, orgIds: ModelId[]): Promise<boolean> {
  if (!orgIds.length) {
    return false;
  }
  const rows = await db
    .select({ id: sensors.id })
    .from(sensors)
    .innerJoin(sites, eq(sensors.siteId, sites.id))
    .where(and(eq(sites.enabled, true), eq(sensors.id, sensorId), arrayOverlaps(sites.orgTree, orgIds), hasEnabledWebEndPoint));
  return rows.length > 0;
}
