import { type SQLWrapper, and, eq, isNull, sql } from "drizzle-orm";
import { ROOT_ORG_ID } from "../../middleware/orgAccess";
import { db } from "../index";
import { orgs } from "../schema";

export function getSubOrgs(orgId: number, includeDisabled = true) {
  // TODO: Add cache

  const conditions: SQLWrapper[] = [];
  if (!includeDisabled) {
    conditions.push(eq(orgs.enabled, true), isNull(orgs.disabledDate));
  }
  if (orgId !== ROOT_ORG_ID) {
    conditions.push(sql`${orgId} = ANY(${orgs.orgTree})`);
  }

  return db
    .select({
      id: orgs.id,
      name: orgs.name,
      ...(includeDisabled ? { enabled: orgs.enabled } : {}),
    })
    .from(orgs)
    .where(and(...conditions));
}
