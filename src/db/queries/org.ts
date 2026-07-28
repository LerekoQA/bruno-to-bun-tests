import { and, arrayOverlaps, eq, inArray, or, type SQL } from "drizzle-orm";

import { ROOT_ORG_ID } from "@/guards/shared";
import type { ModelId } from "@/models/common/modelId";
import { checkCacheOrQuery, DEFAULT_CACHE_PREFIX } from "@/util/cache";
import { logger } from "@/util/logger";

import { db } from "..";
import { orgs } from "../schemas/orgs";
import { userOrgRoles } from "../schemas/userOrgRoles";
import { arrayRemoveNulls, orgTreeScope } from "../utils";

// Gets a list of all sub-orgs of a given org, by searching through the org tree entries
// Uses a 5min TTL for cache lookups
export async function getSubOrgs(orgId: ModelId, includeDisabled = true) {
  const cacheKey = `${DEFAULT_CACHE_PREFIX}:sub-orgs:${orgId}:${includeDisabled ? "all" : "enabled"}`;
  const conditions: (SQL | undefined)[] = [];

  if (!includeDisabled) {
    conditions.push(eq(orgs.enabled, true));
  }

  conditions.push(orgTreeScope(orgs.orgTree, orgId));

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

// Org display names by id. Can include disabled orgs so historical events on disabled orgs still resolve.
export async function getOrgNamesByIds(ids: ModelId[], includeDisabled = false): Promise<{ id: ModelId; name: string }[]> {
  if (!ids.length) {
    return [];
  }
  return db
    .select({ id: orgs.id, name: orgs.name })
    .from(orgs)
    .where(and(inArray(orgs.id, ids), includeDisabled ? undefined : eq(orgs.enabled, true)));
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

/**
 * Checks whether the target user belongs to an organization that shares a branch with any of the
 * requester's organizations — i.e. an ancestor of, the same as, or a descendant of a requester org.
 * Users in sibling/cousin subtrees are not accessible, which prevents one client's data from
 * leaking to another while still allowing a user to see those who sit above them in the tree.
 *
 * Root-org members are visible to every requester: root is each org's ancestor, but org_tree omits
 * it and VMS logins refuse root claims, so tree math alone would resolve root staff for no one.
 * @todo to be refactored via BAC-106
 */
export async function isUserAccessibleByOrgs(targetUserId: ModelId, requesterOrgIds: ModelId[]) {
  if (!requesterOrgIds.length) {
    // Org-less (direct-assignment) requesters still resolve root staff.
    const targetRootRoles = await db.$count(userOrgRoles, and(eq(userOrgRoles.userId, targetUserId), eq(userOrgRoles.orgId, ROOT_ORG_ID)));
    return targetRootRoles > 0;
  }

  // The requester's own orgs plus every ancestor on their path to root. An org's orgTree already
  // contains itself and its ancestors (the root org is omitted from the tree), so root is seeded
  // explicitly — it is an ancestor of every org.
  const requesterOrgs = await db
    .select({ orgTree: arrayRemoveNulls(orgs.orgTree) })
    .from(orgs)
    .where(inArray(orgs.id, requesterOrgIds));

  const selfAndAncestorOrgIds = new Set<number>([ROOT_ORG_ID, ...requesterOrgIds]);
  for (const { orgTree } of requesterOrgs) {
    for (const orgId of orgTree) {
      selfAndAncestorOrgIds.add(orgId);
    }
  }

  const [row] = await db
    .select({ orgId: userOrgRoles.orgId })
    .from(userOrgRoles)
    .innerJoin(orgs, eq(orgs.id, userOrgRoles.orgId))
    .where(
      and(
        eq(userOrgRoles.userId, targetUserId),
        or(
          // Target sits in one of the requester's orgs or an ancestor of them
          inArray(orgs.id, [...selfAndAncestorOrgIds]),
          // Target sits in a sub-org of one of the requester's orgs
          arrayOverlaps(orgs.orgTree, requesterOrgIds),
        ),
      ),
    )
    .limit(1);

  if (row?.orgId) {
    logger.debug(`User ${targetUserId} is accessible via org ${row.orgId} for requester orgs [${requesterOrgIds.join(", ")}]`);
  }

  return !!row;
}
