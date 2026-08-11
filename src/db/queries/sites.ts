import { and, arrayOverlaps, eq, inArray, sql } from "drizzle-orm";
import type { Logger } from "winston";

import type { ModelId } from "@/models/common/modelId";
import type { VmsSite } from "@/models/vms/site";
import { anyTrue } from "@/util/promises";
import { buildSiteDetailsMeta, extractSiteDetailsMeta } from "@/util/siteDetails";

import { db } from "..";
import { alertEndPoints } from "../schemas/alertEndPoints";
import { alertWebUserEndPoint } from "../schemas/alertWebUserEndPoint";
import { billingRates } from "../schemas/billingRates";
import { dataOrigin } from "../schemas/dataOrigin";
import { orgs } from "../schemas/orgs";
import { type SiteDetailsUpdateDto, sites, vmsSiteListColumns } from "../schemas/sites";
import { arrayRemoveNulls } from "../utils";
import { hasEnabledWebEndPoint } from "./alertEndPoints";

export function siteAccessibleByOrg(orgIds: ModelId[]) {
  return and(eq(sites.enabled, true), arrayOverlaps(sites.orgTree, orgIds), hasEnabledWebEndPoint);
}

export function siteAccessibleByDirectAssignment(userId: ModelId) {
  return and(
    eq(alertWebUserEndPoint.userId, userId),
    eq(alertEndPoints.enabled, true),
    eq(alertEndPoints.endPointType, "web"),
    eq(sites.enabled, true),
  );
}

function selectFullSites() {
  return db
    .select(vmsSiteListColumns())
    .from(sites)
    .innerJoin(orgs, eq(sites.orgId, orgs.id))
    .leftJoin(billingRates, eq(sites.billingRateId, billingRates.id));
}

function selectDirectSites() {
  return db
    .select(vmsSiteListColumns())
    .from(alertWebUserEndPoint)
    .innerJoin(alertEndPoints, eq(alertWebUserEndPoint.endPointId, alertEndPoints.id))
    .innerJoin(sites, eq(alertEndPoints.siteId, sites.id))
    .innerJoin(orgs, eq(sites.orgId, orgs.id))
    .leftJoin(billingRates, eq(sites.billingRateId, billingRates.id));
}

export async function getVmsSites(userId: ModelId, orgIds: ModelId[]) {
  async function fetchByOrg() {
    if (!orgIds.length) {
      return [];
    }
    return selectFullSites().where(siteAccessibleByOrg(orgIds));
  }

  async function fetchByDirect() {
    return selectDirectSites().where(siteAccessibleByDirectAssignment(userId));
  }

  const [orgRows, directRows] = await Promise.all([fetchByOrg(), fetchByDirect()]);
  const merged = new Map<ModelId, VmsSite>();
  for (const row of orgRows) {
    merged.set(row.siteId, row);
  }
  for (const row of directRows) {
    merged.set(row.siteId, row);
  }
  return Array.from(merged.values());
}

// simplified version of getVmsSites for realtime subscriptions
export async function getAccessibleSiteIds(userId: ModelId, orgIds: ModelId[]): Promise<ModelId[]> {
  async function fetchByOrg() {
    if (!orgIds.length) {
      return [];
    }
    return db.select({ id: sites.id }).from(sites).where(siteAccessibleByOrg(orgIds));
  }

  async function fetchByDirect() {
    return db
      .select({ id: sites.id })
      .from(alertWebUserEndPoint)
      .innerJoin(alertEndPoints, eq(alertWebUserEndPoint.endPointId, alertEndPoints.id))
      .innerJoin(sites, eq(alertEndPoints.siteId, sites.id))
      .where(siteAccessibleByDirectAssignment(userId));
  }

  const [orgRows, directRows] = await Promise.all([fetchByOrg(), fetchByDirect()]);
  const ids = new Set<ModelId>();
  for (const row of orgRows) {
    ids.add(row.id);
  }
  for (const row of directRows) {
    ids.add(row.id);
  }
  return [...ids];
}

export async function getSiteMetaBySiteId(siteId: ModelId) {
  const [row] = await db
    .select({
      meta: alertEndPoints.meta,
      updatedAt: alertEndPoints.lastUpdated,
    })
    .from(alertEndPoints)
    .where(and(eq(alertEndPoints.siteId, siteId), eq(alertEndPoints.endPointType, "web"), eq(alertEndPoints.enabled, true)))
    .limit(1);

  if (!row) {
    return undefined;
  }

  return row;
}

export async function getSiteMetaBySiteIds(siteIds: ModelId[]) {
  if (!siteIds.length) {
    return [];
  }
  return db
    .select({
      siteId: alertEndPoints.siteId,
      meta: alertEndPoints.meta,
    })
    .from(alertEndPoints)
    .where(and(inArray(alertEndPoints.siteId, siteIds), eq(alertEndPoints.endPointType, "web"), eq(alertEndPoints.enabled, true)));
}

// Group + name context for activity log entries; the FE derives its "group" column from orgId/orgName.
export async function getSiteOrgContext(siteId: ModelId) {
  const [site] = await db
    .select({ siteName: sites.name, orgId: sites.orgId, orgName: orgs.name })
    .from(sites)
    .leftJoin(orgs, eq(sites.orgId, orgs.id))
    .where(eq(sites.id, siteId));
  return { siteName: site?.siteName, orgId: site?.orgId, orgName: site?.orgName ?? undefined };
}

export async function getSiteBillingDataOriginName(siteId: ModelId): Promise<string | undefined> {
  const [row] = await db
    .select({ dataOriginName: dataOrigin.name })
    .from(sites)
    .leftJoin(billingRates, eq(sites.billingRateId, billingRates.id))
    .leftJoin(dataOrigin, eq(billingRates.dataOriginId, dataOrigin.id))
    .where(eq(sites.id, siteId));
  return row?.dataOriginName ?? undefined;
}

export async function getSiteMeta(siteId: ModelId) {
  const [site] = await db.select({ meta: sites.meta }).from(sites).where(eq(sites.id, siteId));
  return site;
}

export async function setSiteWireguardDevice(siteId: ModelId, device: unknown) {
  const [row] = await db
    .update(sites)
    .set({ meta: sql`coalesce(${sites.meta}, '{}'::jsonb) || ${JSON.stringify({ wireguard_device: device })}::jsonb` })
    .where(eq(sites.id, siteId))
    .returning({ id: sites.id });
  return row;
}

export async function getSiteOrgId(siteId: ModelId): Promise<ModelId | undefined> {
  const [site] = await db.select({ orgId: sites.orgId }).from(sites).where(eq(sites.id, siteId));
  return site?.orgId;
}

export async function userHasAnyVmsSite(userId: ModelId, orgIds: ModelId[]): Promise<boolean> {
  async function hasOrgAccess() {
    if (!orgIds.length) {
      return false;
    }
    const [row] = await db.select({ id: sites.id }).from(sites).where(siteAccessibleByOrg(orgIds)).limit(1);
    return !!row;
  }

  async function hasDirectAccess() {
    const [row] = await db
      .select({ id: alertWebUserEndPoint.id })
      .from(alertWebUserEndPoint)
      .innerJoin(alertEndPoints, eq(alertWebUserEndPoint.endPointId, alertEndPoints.id))
      .innerJoin(sites, eq(alertEndPoints.siteId, sites.id))
      .where(siteAccessibleByDirectAssignment(userId))
      .limit(1);
    return !!row;
  }

  return anyTrue([hasOrgAccess(), hasDirectAccess()]);
}

export async function getSiteDetails(siteId: ModelId, logger: Logger) {
  const [row] = await db
    .select({
      name: sites.name,
      address: sites.address,
      timezone: sites.timezoneStr,
      notes: sites.note,
      alertIqEnabled: sites.alertIqEnabled,
      meta: sites.meta,
    })
    .from(sites)
    .where(eq(sites.id, siteId))
    .limit(1);

  if (!row) {
    return row;
  }

  const { meta, ...details } = row;
  return { ...details, ...extractSiteDetailsMeta(meta, logger) };
}

export async function updateSiteDetails(siteId: ModelId, data: SiteDetailsUpdateDto, logger: Logger) {
  const detailsMeta = buildSiteDetailsMeta(data);

  const [row] = await db
    .update(sites)
    .set({
      name: data.name,
      address: data.address ?? null,
      timezoneStr: data.timezone,
      note: data.notes ?? null,
      meta: sql`coalesce(${sites.meta}, '{}'::jsonb) || ${JSON.stringify(detailsMeta)}::jsonb`,
    })
    .where(eq(sites.id, siteId))
    .returning({
      name: sites.name,
      address: sites.address,
      timezone: sites.timezoneStr,
      notes: sites.note,
      alertIqEnabled: sites.alertIqEnabled,
      meta: sites.meta,
    });

  if (!row) {
    return row;
  }

  const { meta, ...details } = row;
  return { ...details, ...extractSiteDetailsMeta(meta, logger) };
}

export async function updateSiteAlertIq(siteId: ModelId, enabled: boolean) {
  const [row] = await db
    .update(sites)
    .set({ alertIqEnabled: enabled })
    .where(eq(sites.id, siteId))
    .returning({ alertIqEnabled: sites.alertIqEnabled });

  return row;
}

export async function getSiteProvisioningInfo(siteId: number) {
  return db
    .select({
      siteId: sites.id,
      name: sites.name,
      enabled: sites.enabled,
      timezoneStr: sites.timezoneStr,
      orgId: sites.orgId,
      orgName: orgs.name,
      orgTree: arrayRemoveNulls(sites.orgTree),
      productName: billingRates.product,
      meta: sites.meta,
    })
    .from(sites)
    .innerJoin(orgs, eq(sites.orgId, orgs.id))
    .leftJoin(billingRates, eq(sites.billingRateId, billingRates.id))
    .where(eq(sites.id, siteId))
    .limit(1);
}

// Site display names by id. Can include disabled sites so historical events on disabled sites still resolve.
export async function getSiteNamesByIds(ids: ModelId[], includeDisabled = false): Promise<{ id: ModelId; name: string }[]> {
  if (!ids.length) {
    return [];
  }
  return db
    .select({ id: sites.id, name: sites.name })
    .from(sites)
    .where(and(inArray(sites.id, ids), includeDisabled ? undefined : eq(sites.enabled, true)));
}
