import { and, countDistinct, eq, type SQL } from "drizzle-orm";
import type { ModelId } from "../../models/common/modelId";
import { db } from "../index";
import { type DynDnsStatus, dynDnsConfig } from "../schemas/dyndnsConfiguration";
import { orgs } from "../schemas/orgs";
import { sites } from "../schemas/sites";

type DynDnsConfigInsert = typeof dynDnsConfig.$inferInsert;

export async function getDynDnsConfigBySiteId(siteId: ModelId) {
  return db.select().from(dynDnsConfig).where(eq(dynDnsConfig.siteId, siteId));
}

export async function getDynDnsConfigById(id: string) {
  const [config] = await db.select().from(dynDnsConfig).where(eq(dynDnsConfig.id, id)).limit(1);
  return config;
}

export async function createDynDnsConfig(data: DynDnsConfigInsert) {
  const [created] = await db.insert(dynDnsConfig).values(data).returning();
  return created;
}

export async function updateDynDnsStatus(id: string, status: DynDnsStatus, lastIp?: string) {
  const [updated] = await db
    .update(dynDnsConfig)
    .set({ status, ...(lastIp !== undefined && { lastIp }) })
    .where(eq(dynDnsConfig.id, id))
    .returning();
  return updated;
}

export async function getActiveHostnameCountSnapshotsBySubOrg(clientSubOrgId?: number) {
  const conditions: SQL[] = [eq(orgs.orgLevel, 3), eq(dynDnsConfig.status, "active")];
  if (clientSubOrgId !== undefined) {
    conditions.push(eq(orgs.id, clientSubOrgId));
  }

  return await db
    .select({
      clientSubOrgId: orgs.id,
      clientSubOrgName: orgs.name,
      activeHostnameCount: countDistinct(dynDnsConfig.hostname),
    })
    .from(dynDnsConfig)
    .innerJoin(sites, eq(dynDnsConfig.siteId, sites.id))
    .innerJoin(orgs, eq(sites.orgId, orgs.id))
    .where(and(...conditions))
    .groupBy(orgs.id, orgs.name);
}
