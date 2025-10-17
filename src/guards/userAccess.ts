import { isUserInOrg, isUserUnderOrg } from "../db/queries/org";
import type { ValidatedContext } from "../middleware/decodeUser";
import type { ModelId } from "../models/common/modelId";
import { logger as baseLogger } from "../util/logger";
import { ROOT_ORG_ID } from "./orgAccess";
import { updateResourceCheckFlag } from "./shared";

const logger = baseLogger.child({ label: "USER-GUARD" });

export async function canAccessUser(userId: ModelId, ctx: ValidatedContext, includeSubOrgs: boolean) {
  const { entryOrgId, userId: accessingUserId } = ctx.var.user;

  if (userId === accessingUserId) {
    logger.debug(`Access to ${userId} granted due to self access`, {});
    return updateResourceCheckFlag(ctx, true);
  }

  // Access to the root org gives access to all orgs
  if (entryOrgId === ROOT_ORG_ID) {
    logger.debug(`Access to ${userId} granted due to root org access`, {});
    return updateResourceCheckFlag(ctx, true);
  }

  // TODO: Add caching to this, make sure it works nicely with v1 API
  const accessGranted = await isUserInOrg(userId, entryOrgId, includeSubOrgs);
  return updateResourceCheckFlag(ctx, accessGranted);
}

export async function canModifyUser(userId: ModelId, ctx: ValidatedContext) {
  const { entryOrgId, userId: accessingUserId } = ctx.var.user;

  if (userId === accessingUserId) {
    logger.debug(`Access to ${userId} granted due to self access`, {});
    return updateResourceCheckFlag(ctx, true);
  }

  // Access to the root org gives access to all orgs
  if (entryOrgId === ROOT_ORG_ID) {
    logger.debug(`Access to ${userId} granted due to root org access`, {});
    return updateResourceCheckFlag(ctx, true);
  }

  const accessGranted = await isUserUnderOrg(userId, entryOrgId);
  return updateResourceCheckFlag(ctx, accessGranted);
}
