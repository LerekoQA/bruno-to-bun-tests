import { getSubOrgs } from "../db/queries/org";
import type { ValidatedContext } from "../middleware/decodeUser";
import type { ModelId } from "../models/common/modelId";
import { logger as baseLogger } from "../util/logger";
import { ROOT_ORG_ID, updateResourceCheckFlag } from "./shared";

const logger = baseLogger.child({ label: "ORG-GUARD" });

export async function canAccessOrgs(orgIds: ModelId[], ctx: ValidatedContext) {
  if (!orgIds.length) {
    return true;
  }

  const { entryOrgId } = ctx.var.user;
  if (entryOrgId <= 0) {
    return updateResourceCheckFlag(ctx, false);
  }

  // Access to the root org gives access to all orgs
  if (entryOrgId === ROOT_ORG_ID) {
    logger.debug(`Access to orgs ${orgIds.join()} granted due to root org access`, {});
    return updateResourceCheckFlag(ctx, true);
  }

  const subOrgs = await getSubOrgs(entryOrgId, true);

  for (const orgId of orgIds) {
    if (entryOrgId !== orgId && !subOrgs?.find(org => org.id === orgId)) {
      logger.debug(`Access denied to org ${orgId}`);
      return updateResourceCheckFlag(ctx, false);
    }
  }

  logger.debug(`Access to orgs ${orgIds.join()} granted via org ${entryOrgId}`);
  return updateResourceCheckFlag(ctx, true);
}

export async function canAccessOrg(orgId: ModelId, ctx: ValidatedContext) {
  return canAccessOrgs([orgId], ctx);
}
