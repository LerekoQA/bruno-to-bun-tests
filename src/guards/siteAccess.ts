import { inArray } from "drizzle-orm";

import { db } from "../db";
import { getSubOrgs } from "../db/queries/org";
import { sites } from "../db/schemas/sites";
import type { ValidatedContext } from "../middleware/decodeUser";
import type { ModelId } from "../models/common/modelId";
import { logger as baseLogger } from "../util/logger";
import { ROOT_ORG_ID, updateResourceCheckFlag } from "./shared";

const logger = baseLogger.child({ label: "SITE-GUARD" });

export async function canAccessSites(siteIds: ModelId[], ctx: ValidatedContext) {
  if (!siteIds.length) {
    return true;
  }

  const { entryOrgId } = ctx.var.user;
  if (entryOrgId <= 0) {
    return updateResourceCheckFlag(ctx, false);
  }

  // Access to the root org gives access to all orgs
  if (entryOrgId === ROOT_ORG_ID) {
    logger.debug(`Access to ${siteIds.join()} granted due to root org access`, {});
    return updateResourceCheckFlag(ctx, true);
  }

  const siteOrgIds = await db.select({ orgId: sites.orgId, siteId: sites.id }).from(sites).where(inArray(sites.id, siteIds));
  if (siteOrgIds.length !== siteIds.length) {
    logger.debug(`One or more sites in list ${siteIds.join()} not found`);
    return updateResourceCheckFlag(ctx, false);
  }

  const subOrgs = await getSubOrgs(entryOrgId, true);

  for (const { orgId, siteId } of siteOrgIds) {
    if (entryOrgId !== orgId && !subOrgs?.find(org => org.id === orgId)) {
      logger.debug(`Access denied to site ${siteId} (orgId=${orgId})`);
      return updateResourceCheckFlag(ctx, false);
    }
  }

  logger.debug(`Access to sites ${siteIds.join()} granted via org ${entryOrgId}`);
  return updateResourceCheckFlag(ctx, true);
}

export async function canAccessSite(siteId: ModelId, ctx: ValidatedContext) {
  return canAccessSites([siteId], ctx);
}
