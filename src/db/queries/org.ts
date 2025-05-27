import { type SQLWrapper, and, eq, isNull, sql } from "drizzle-orm";

import { ROOT_ORG_ID } from "../../middleware/orgAccess";
import { checkCacheOrQuery } from "../../util/cache";
import { db } from "../index";
import { orgs } from "../schema";

const CACHE_PREFIX = "sub-orgs";

export async function getSubOrgs(orgId: number, includeDisabled = true) {
  const cacheKey = `${CACHE_PREFIX}:${orgId}:${includeDisabled ? "all" : "enabled"}`;
  const conditions: SQLWrapper[] = [];
  if (!includeDisabled) {
    conditions.push(eq(orgs.enabled, true), isNull(orgs.disabledDate));
  }
  if (orgId !== ROOT_ORG_ID) {
    conditions.push(sql`${orgId} = ANY(${orgs.orgTree})`);
  }

  return await checkCacheOrQuery(cacheKey, () =>
    db
      .select({
        id: orgs.id,
        name: orgs.name,
        ...(includeDisabled ? { enabled: orgs.enabled } : {}),
      })
      .from(orgs)
      .where(and(...conditions)),
  );
}
