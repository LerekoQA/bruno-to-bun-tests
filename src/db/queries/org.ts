import { type SQL, and, arrayOverlaps, eq, isNull, or } from "drizzle-orm";

import { ROOT_ORG_ID } from "../../guards/orgAccess";
import type { ModelId } from "../../models/common/modelId";
import { DEFAULT_CACHE_PREFIX, checkCacheOrQuery } from "../../util/cache";
import { logger } from "../../util/logger";
import { db } from "../index";
import { orgs } from "../schemas/orgs";
import { userOrgRoles } from "../schemas/userOrgRoles";
import { arrayRemoveNulls } from "../utils";

// Gets a list of all sub-orgs of a given org, by searching through the org tree entries
// Uses a 5min  TTL for cache lookups
export async function getSubOrgs(orgId: ModelId, includeDisabled = true) {
  const cacheKey = `${DEFAULT_CACHE_PREFIX}:sub-orgs:${orgId}:${includeDisabled ? "all" : "enabled"}`;
  const conditions: SQL[] = [];

  if (!includeDisabled) {
    conditions.push(eq(orgs.enabled, true), isNull(orgs.disabledDate));
  }

  // Root org has access to all orgs and is not currently included in the org tree
  if (orgId !== ROOT_ORG_ID) {
    conditions.push(arrayOverlaps(orgs.orgTree, [orgId]));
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

export async function isUserInOrg(userId: ModelId, parentOrgId: ModelId, includeSubOrgs: boolean) {
  if (includeSubOrgs) {
    // Select all roles for the user where the parent orgId is in the org tree
    const conditions = [
      // The org tree omits the root org, so we need to include it explicitly
      or(arrayOverlaps(orgs.orgTree, [parentOrgId]), eq(orgs.id, ROOT_ORG_ID)),
      eq(userOrgRoles.orgId, orgs.id),
      eq(userOrgRoles.userId, userId),
    ];

    const res = await db
      .select({ orgId: userOrgRoles.orgId })
      .from(userOrgRoles)
      .innerJoin(orgs, eq(orgs.id, userOrgRoles.orgId))
      .where(and(...conditions));

    if (res[0]?.orgId) {
      logger.debug(`User ${userId} is included in org ${parentOrgId} via org ${res[0].orgId}`);
    }

    return res.length > 0;
  }

  // Direct check if the user is in the parent org
  const roleCount = await db.$count(userOrgRoles, and(eq(userOrgRoles.orgId, parentOrgId), eq(userOrgRoles.userId, userId)));
  return roleCount > 0;
}

// Check if the user is exclusively in the parent org and sub-orgs
export async function isUserUnderOrg(userId: ModelId, parentOrgId: ModelId) {
  // All users reside under the root org
  if (parentOrgId === ROOT_ORG_ID) {
    return true;
  }

  const orgMemberships = await db
    .select({ orgId: userOrgRoles.orgId, orgTree: arrayRemoveNulls(orgs.orgTree) })
    .from(userOrgRoles)
    .innerJoin(orgs, eq(orgs.id, userOrgRoles.orgId))
    .where(eq(userOrgRoles.userId, userId));

  // User is not a member of any organisations
  if (!orgMemberships.length) {
    return false;
  }

  for (const { orgId, orgTree } of orgMemberships) {
    if (orgId === parentOrgId) {
      continue;
    }

    // User is a member of an org that is not a parent, therefore they are not under exclusively under the parent org
    if (!orgTree.includes(parentOrgId)) {
      logger.debug(`User ${userId} is not under org ${parentOrgId} due to membership in org ${orgId}`);
      return false;
    }
  }

  return true;
}
