import { isUserInOrg, isUserUnderOrg } from "../db/queries/org";
import type { ModelId } from "../models/common/modelId";
import { logger as baseLogger } from "../util/logger";
import { ROOT_ORG_ID } from "./orgAccess";

const logger = baseLogger.child({ label: "USER-GUARD" });

export async function canAccessUser(userId: ModelId, memberOrgId: ModelId, includeSubOrgs: boolean) {
  // Access to the root org gives access to all orgs
  if (memberOrgId === ROOT_ORG_ID) {
    logger.debug(`Access to ${userId} granted due to root org access`, {});
    return true;
  }

  return await isUserInOrg(userId, memberOrgId, includeSubOrgs);
}

export async function canModifyUser(userId: ModelId, memberOrgId: ModelId) {
  // Access to the root org gives access to all orgs
  if (memberOrgId === ROOT_ORG_ID) {
    logger.debug(`Access to ${userId} granted due to root org access`, {});
    return true;
  }

  return await isUserUnderOrg(userId, memberOrgId);
}
