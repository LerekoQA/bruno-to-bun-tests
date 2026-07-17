import { and, eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { isUserAccessibleByOrgs } from "../db/queries/org";
import { siteAccessibleByDirectAssignment, siteAccessibleByOrg } from "../db/queries/sites";
import { alertEndPoints } from "../db/schemas/alertEndPoints";
import { alertWebUserEndPoint } from "../db/schemas/alertWebUserEndPoint";
import { sensors } from "../db/schemas/sensors";
import { sites } from "../db/schemas/sites";
import type { ModelId } from "../models/common/modelId";
import { anyTrue } from "../util/promises";

export async function canVmsAccessSites(siteIds: ModelId[], userId: ModelId, orgIds: ModelId[]): Promise<boolean> {
  if (!siteIds.length) {
    return true;
  }

  async function accessibleByOrg() {
    if (!orgIds.length) {
      return [];
    }
    return db
      .select({ id: sites.id })
      .from(sites)
      .where(and(siteAccessibleByOrg(orgIds), inArray(sites.id, siteIds)));
  }

  async function accessibleByDirect() {
    return db
      .select({ id: sites.id })
      .from(alertWebUserEndPoint)
      .innerJoin(alertEndPoints, eq(alertWebUserEndPoint.endPointId, alertEndPoints.id))
      .innerJoin(sites, eq(alertEndPoints.siteId, sites.id))
      .where(and(siteAccessibleByDirectAssignment(userId), inArray(sites.id, siteIds)));
  }

  const [orgRows, directRows] = await Promise.all([accessibleByOrg(), accessibleByDirect()]);
  const accessible = new Set<number>();
  for (const row of orgRows) {
    accessible.add(row.id);
  }
  for (const row of directRows) {
    accessible.add(row.id);
  }
  return new Set(siteIds).size === accessible.size;
}

export async function canVmsAccessSensor(sensorId: ModelId, userId: ModelId, orgIds: ModelId[]): Promise<boolean> {
  async function viaOrg() {
    if (!orgIds.length) {
      return false;
    }
    const [row] = await db
      .select({ id: sensors.id })
      .from(sensors)
      .innerJoin(sites, eq(sensors.siteId, sites.id))
      .where(and(siteAccessibleByOrg(orgIds), eq(sensors.id, sensorId)))
      .limit(1);
    return !!row;
  }

  async function viaDirect() {
    const [row] = await db
      .select({ id: sensors.id })
      .from(alertWebUserEndPoint)
      .innerJoin(alertEndPoints, eq(alertWebUserEndPoint.endPointId, alertEndPoints.id))
      .innerJoin(sites, eq(alertEndPoints.siteId, sites.id))
      .innerJoin(sensors, eq(sensors.siteId, sites.id))
      .where(and(siteAccessibleByDirectAssignment(userId), eq(sensors.id, sensorId)))
      .limit(1);
    return !!row;
  }

  return anyTrue([viaOrg(), viaDirect()]);
}

export async function canVmsAccessUser(targetUserId: ModelId, requesterUserId: ModelId, orgIds: ModelId[]): Promise<boolean> {
  // A user can always view their own details
  if (targetUserId === requesterUserId) {
    return true;
  }

  return isUserAccessibleByOrgs(targetUserId, orgIds);
}
