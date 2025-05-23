import { getSubOrgs } from "../db/queries/org";
import type { ModelId } from "../models/common/modelId";
import { logger as baseLogger } from "../util/logger";

export const ROOT_ORG_ID: ModelId = 1;
const logger = baseLogger.child({ label: "ORG-GUARD" });

export async function canAccessOrg(orgId: ModelId, memberOrgId: ModelId) {
  if (Number.isNaN(memberOrgId) || memberOrgId < 0) {
    return false;
  }

  // Access to the root org gives access to all orgs
  if (memberOrgId === ROOT_ORG_ID) {
    logger.debug(`Access to ${orgId} granted due to root org access`, {});
    return true;
  }

  // Direct access to the org
  if (memberOrgId === orgId) {
    logger.debug(`Direct access to ${orgId} granted`);
    return true;
  }

  const subOrgs = await getSubOrgs(memberOrgId, true);
  if (subOrgs?.find(org => org.id === orgId)) {
    logger.debug(`Indirect access to ${orgId} granted via org ${memberOrgId}`);
    return true;
  }

  logger.debug(`Access denied to org ${orgId}`);
  return false;
}
