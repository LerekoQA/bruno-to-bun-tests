import { and, desc, eq, or, type SQL, type SQLWrapper, sql } from "drizzle-orm";

import type { ModelId } from "@/models/common/modelId";
import { SearchEntityType, type SearchResult } from "@/models/search";

import { db } from "..";
import { ajax } from "../schemas/ajax";
import { hubs } from "../schemas/hubs";
import { orgs } from "../schemas/orgs";
import { sensors } from "../schemas/sensors";
import { sites } from "../schemas/sites";
import { userOrgRoles } from "../schemas/userOrgRoles";
import { users } from "../schemas/users";
import { arrayRemoveNulls, like, lower, orgTreeScope, trigramSimilarity } from "../utils";

// A search result paired with the DB-computed relevance rank used to order results across entity types.
export type RankedResult = { result: SearchResult; rank: number };

function buildLikePattern(searchString: string): string {
  return `%${searchString.replace(/[%_\\]/g, "\\$&")}%`;
}

function matchScore(value: string, textColumns: SQLWrapper[], numericId?: number, idColumn?: SQLWrapper): SQL<number> {
  const idBoost = numericId !== undefined && idColumn ? sql`(case when ${idColumn} = ${numericId} then 1 else 0 end)` : sql`0`;
  const similarities = sql.join(
    textColumns.map(column => trigramSimilarity(lower(column), value)),
    sql`, `,
  );
  return sql<number>`(${idBoost} + greatest(${similarities}))`;
}

export async function searchOrgs(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<RankedResult[]> {
  const lowered = searchString.toLowerCase();
  const pattern = buildLikePattern(lowered);
  const numericId = parsePositiveInt(searchString);
  const rank = matchScore(lowered, [orgs.name], numericId, orgs.id);

  const conditions: (SQL | undefined)[] = [
    or(like(lower(orgs.name), pattern), ...(numericId ? [eq(orgs.id, numericId)] : [])),
    orgTreeScope(orgs.orgTree, entryOrgId),
    eq(orgs.enabled, true),
  ];

  const rows = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      orgTree: arrayRemoveNulls(orgs.orgTree),
      rank,
    })
    .from(orgs)
    .where(and(...conditions))
    .orderBy(sql`${rank} desc`)
    .limit(queryLimit);

  return rows.map(row => ({
    rank: row.rank,
    result: {
      type: SearchEntityType.Org as const,
      orgId: row.id,
      name: row.name,
      orgTree: row.orgTree,
    },
  }));
}

export async function searchSites(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<RankedResult[]> {
  const lowered = searchString.toLowerCase();
  const pattern = buildLikePattern(lowered);
  const numericId = parsePositiveInt(searchString);
  const rank = matchScore(lowered, [sites.name], numericId, sites.id);

  const conditions: (SQL | undefined)[] = [
    or(like(lower(sites.name), pattern), ...(numericId ? [eq(sites.id, numericId)] : [])),
    orgTreeScope(sites.orgTree, entryOrgId),
    eq(sites.enabled, true),
  ];

  const rows = await db
    .select({
      id: sites.id,
      name: sites.name,
      orgId: sites.orgId,
      orgTree: arrayRemoveNulls(sites.orgTree),
      rank,
    })
    .from(sites)
    .where(and(...conditions))
    .orderBy(sql`${rank} desc`)
    .limit(queryLimit);

  return rows.map(row => ({
    rank: row.rank,
    result: {
      type: SearchEntityType.Site as const,
      siteId: row.id,
      name: row.name,
      orgId: row.orgId,
      orgTree: row.orgTree,
    },
  }));
}

export async function searchSensors(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<RankedResult[]> {
  const lowered = searchString.toLowerCase();
  const pattern = buildLikePattern(lowered);
  const numericId = parsePositiveInt(searchString);
  const rank = matchScore(lowered, [sensors.humanName, sensors.sensorIdStr], numericId, sensors.id);

  const conditions: (SQL | undefined)[] = [
    or(
      like(lower(sensors.humanName), pattern),
      like(lower(sensors.sensorIdStr), pattern),
      ...(numericId ? [eq(sensors.id, numericId)] : []),
    ),
    orgTreeScope(sites.orgTree, entryOrgId),
    eq(sensors.enabled, true),
  ];

  const rows = await db
    .select({
      id: sensors.id,
      sensorIdStr: sensors.sensorIdStr,
      humanName: sensors.humanName,
      siteId: sensors.siteId,
      siteName: sites.name,
      orgTree: arrayRemoveNulls(sites.orgTree),
      rank,
    })
    .from(sensors)
    .innerJoin(sites, eq(sensors.siteId, sites.id))
    .where(and(...conditions))
    .orderBy(sql`${rank} desc`)
    .limit(queryLimit);

  return rows.map(row => ({
    rank: row.rank,
    result: {
      type: SearchEntityType.Sensor as const,
      sensorId: row.id,
      sensorIdStr: row.sensorIdStr,
      name: row.humanName,
      siteId: row.siteId,
      siteName: row.siteName,
      orgTree: row.orgTree,
    },
  }));
}

export async function searchHubs(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<RankedResult[]> {
  const lowered = searchString.toLowerCase();
  const pattern = buildLikePattern(lowered);
  const numericId = parsePositiveInt(searchString);
  const rank = matchScore(lowered, [hubs.hubIdStr], numericId, hubs.id);

  const conditions: (SQL | undefined)[] = [
    or(like(lower(hubs.hubIdStr), pattern), ...(numericId ? [eq(hubs.id, numericId)] : [])),
    orgTreeScope(hubs.orgTree, entryOrgId),
    eq(hubs.enabled, true),
  ];

  const rows = await db
    .select({
      id: hubs.id,
      hubIdStr: hubs.hubIdStr,
      orgId: hubs.orgId,
      siteId: hubs.siteId,
      orgTree: arrayRemoveNulls(hubs.orgTree),
      rank,
    })
    .from(hubs)
    .where(and(...conditions))
    .orderBy(sql`${rank} desc`)
    .limit(queryLimit);

  return rows.map(row => ({
    rank: row.rank,
    result: {
      type: SearchEntityType.Hub as const,
      hubId: row.id,
      hubIdStr: row.hubIdStr,
      orgId: row.orgId,
      siteId: row.siteId,
      orgTree: row.orgTree,
    },
  }));
}

export async function searchAjaxHubs(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<RankedResult[]> {
  const lowered = searchString.toLowerCase();
  const pattern = buildLikePattern(lowered);
  const numericId = parsePositiveInt(searchString);
  const rank = matchScore(lowered, [ajax.ajaxHubId], numericId, ajax.id);

  const conditions: (SQL | undefined)[] = [
    or(like(lower(ajax.ajaxHubId), pattern), ...(numericId ? [eq(ajax.id, numericId)] : [])),
    orgTreeScope(sites.orgTree, entryOrgId),
    eq(ajax.enabled, true),
  ];

  const rows = await db
    .select({
      id: ajax.id,
      ajaxHubIdStr: ajax.ajaxHubId,
      siteId: ajax.siteId,
      siteName: sites.name,
      orgTree: arrayRemoveNulls(sites.orgTree),
      rank,
    })
    .from(ajax)
    .innerJoin(sites, eq(ajax.siteId, sites.id))
    .where(and(...conditions))
    .orderBy(sql`${rank} desc`)
    .limit(queryLimit);

  return rows.map(row => ({
    rank: row.rank,
    result: {
      type: SearchEntityType.Ajax as const,
      ajaxId: row.id,
      ajaxHubIdStr: row.ajaxHubIdStr,
      siteId: row.siteId,
      siteName: row.siteName,
      orgTree: row.orgTree,
    },
  }));
}

export async function searchUsers(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<RankedResult[]> {
  const lowered = searchString.toLowerCase();
  const pattern = buildLikePattern(lowered);
  const numericId = parsePositiveInt(searchString);

  const fullNameExpr = sql<string>`${users.firstName} || ' ' || ${users.lastName}`;
  const rank = matchScore(lowered, [users.username, users.email, fullNameExpr], numericId, users.id).as("rank");

  const conditions: (SQL | undefined)[] = [
    or(
      like(lower(users.username), pattern),
      like(lower(users.email), pattern),
      like(lower(fullNameExpr), pattern),
      ...(numericId ? [eq(users.id, numericId)] : []),
    ),
    eq(users.enabled, true),
    orgTreeScope(orgs.orgTree, entryOrgId),
  ];

  const rows = await db
    .selectDistinct({
      id: users.id,
      username: users.username,
      fullName: fullNameExpr,
      email: users.email,
      rank,
    })
    .from(users)
    .innerJoin(userOrgRoles, eq(users.id, userOrgRoles.userId))
    .innerJoin(orgs, eq(userOrgRoles.orgId, orgs.id))
    .where(and(...conditions))
    .orderBy(desc(rank))
    .limit(queryLimit);

  return rows.map(row => ({
    rank: row.rank,
    result: {
      type: SearchEntityType.User as const,
      userId: row.id,
      username: row.username,
      fullName: row.fullName,
      email: row.email,
    },
  }));
}

export function parsePositiveInt(value: string): number | undefined {
  if (!/^[1-9]\d*$/.test(value)) {
    return undefined;
  }
  return Number(value);
}
