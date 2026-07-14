import { and, eq, or, type SQL, sql } from "drizzle-orm";

import type { ModelId } from "../../models/common/modelId";
import { SearchEntityType, type SearchResult } from "../../models/search";
import { db } from "../index";
import { hubs } from "../schemas/hubs";
import { orgs } from "../schemas/orgs";
import { sensors } from "../schemas/sensors";
import { sites } from "../schemas/sites";
import { userOrgRoles } from "../schemas/userOrgRoles";
import { users } from "../schemas/users";
import { ilike, orgTreeScope } from "../utils";

function buildLikePattern(searchString: string): string {
  return `%${searchString.replace(/[%_\\]/g, "\\$&")}%`;
}

export async function searchOrgs(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<SearchResult[]> {
  const pattern = buildLikePattern(searchString);
  const numericId = parsePositiveInt(searchString);

  const conditions: (SQL | undefined)[] = [
    or(ilike(orgs.name, pattern), ...(numericId ? [eq(orgs.id, numericId)] : [])),
    orgTreeScope(orgs.orgTree, entryOrgId),
    eq(orgs.enabled, true),
  ];

  const parentOrg = db.select({ id: orgs.id, name: orgs.name }).from(orgs).as("parent_org");

  const rows = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      parentOrgId: orgs.parentOrgId,
      parentOrgName: parentOrg.name,
    })
    .from(orgs)
    .leftJoin(parentOrg, eq(orgs.parentOrgId, parentOrg.id))
    .where(and(...conditions))
    .limit(queryLimit);

  return rows.map(row => ({
    type: SearchEntityType.Org as const,
    orgId: row.id,
    name: row.name,
    parentOrgId: row.parentOrgId,
    parentOrgName: row.parentOrgName,
  }));
}

export async function searchSites(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<SearchResult[]> {
  const pattern = buildLikePattern(searchString);
  const numericId = parsePositiveInt(searchString);

  const conditions: (SQL | undefined)[] = [
    or(ilike(sites.name, pattern), ...(numericId ? [eq(sites.id, numericId)] : [])),
    orgTreeScope(sites.orgTree, entryOrgId),
    eq(sites.enabled, true),
  ];

  const rows = await db
    .select({
      id: sites.id,
      name: sites.name,
      orgId: sites.orgId,
      orgName: orgs.name,
      productName: sql<string | null>`${sites.meta}->>'product_name'`,
    })
    .from(sites)
    .innerJoin(orgs, eq(sites.orgId, orgs.id))
    .where(and(...conditions))
    .limit(queryLimit);

  return rows.map(row => ({
    type: SearchEntityType.Site as const,
    siteId: row.id,
    name: row.name,
    orgId: row.orgId,
    orgName: row.orgName,
    productName: row.productName,
  }));
}

export async function searchSensors(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<SearchResult[]> {
  const pattern = buildLikePattern(searchString);
  const numericId = parsePositiveInt(searchString);

  const conditions: (SQL | undefined)[] = [
    or(ilike(sensors.humanName, pattern), ilike(sensors.sensorIdStr, pattern), ...(numericId ? [eq(sensors.id, numericId)] : [])),
    orgTreeScope(sites.orgTree, entryOrgId),
    eq(sensors.enabled, true),
  ];

  const rows = await db
    .select({
      id: sensors.id,
      sensorIdStr: sensors.sensorIdStr,
      humanName: sensors.humanName,
      siteName: sites.name,
    })
    .from(sensors)
    .innerJoin(sites, eq(sensors.siteId, sites.id))
    .where(and(...conditions))
    .limit(queryLimit);

  return rows.map(row => ({
    type: SearchEntityType.Sensor as const,
    sensorId: row.id,
    sensorIdStr: row.sensorIdStr,
    name: row.humanName,
    siteName: row.siteName,
  }));
}

export async function searchHubs(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<SearchResult[]> {
  const pattern = buildLikePattern(searchString);
  const numericId = parsePositiveInt(searchString);

  const conditions: (SQL | undefined)[] = [
    or(ilike(hubs.hubIdStr, pattern), ...(numericId ? [eq(hubs.id, numericId)] : [])),
    orgTreeScope(hubs.orgTree, entryOrgId),
    eq(hubs.enabled, true),
  ];

  const rows = await db
    .select({
      id: hubs.id,
      hubIdStr: hubs.hubIdStr,
      orgId: hubs.orgId,
      orgName: orgs.name,
    })
    .from(hubs)
    .innerJoin(orgs, eq(hubs.orgId, orgs.id))
    .where(and(...conditions))
    .limit(queryLimit);

  return rows.map(row => ({
    type: SearchEntityType.Hub as const,
    hubId: row.id,
    hubIdStr: row.hubIdStr,
    orgId: row.orgId,
    orgName: row.orgName,
  }));
}

export async function searchUsers(searchString: string, entryOrgId: ModelId, queryLimit: number): Promise<SearchResult[]> {
  const pattern = buildLikePattern(searchString);
  const numericId = parsePositiveInt(searchString);

  const fullNameExpr = sql<string>`${users.firstName} || ' ' || ${users.lastName}`;

  const conditions: (SQL | undefined)[] = [
    or(
      ilike(users.username, pattern),
      ilike(users.email, pattern),
      ilike(fullNameExpr, pattern),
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
    })
    .from(users)
    .innerJoin(userOrgRoles, eq(users.id, userOrgRoles.userId))
    .innerJoin(orgs, eq(userOrgRoles.orgId, orgs.id))
    .where(and(...conditions))
    .limit(queryLimit);

  return rows.map(row => ({
    type: SearchEntityType.User as const,
    userId: row.id,
    username: row.username,
    fullName: row.fullName,
    email: row.email,
  }));
}

function parsePositiveInt(value: string): number | undefined {
  if (!/^[1-9]\d*$/.test(value)) {
    return undefined;
  }
  return Number(value);
}
