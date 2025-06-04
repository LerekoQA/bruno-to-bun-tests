import { getSubOrgs } from "../db/queries/org";
import type { ValidatedContext } from "../middleware/decodeUser";
import type { ModelId } from "../models/common/modelId";
import { logger as baseLogger } from "../util/logger";
import { updateResourceCheckFlag } from "./shared";

export const ROOT_ORG_ID: ModelId = 1;
const logger = baseLogger.child({ label: "ORG-GUARD" });

export async function canAccessOrg(orgId: ModelId, ctx: ValidatedContext) {
  const { entryOrgId } = ctx.var.user;
  if (entryOrgId <= 0) {
    return updateResourceCheckFlag(ctx, false);
  }

  // Access to the root org gives access to all orgs
  if (entryOrgId === ROOT_ORG_ID) {
    logger.debug(`Access to ${orgId} granted due to root org access`, {});
    return updateResourceCheckFlag(ctx, true);
  }

  // Direct access to the org
  if (entryOrgId === orgId) {
    logger.debug(`Direct access to ${orgId} granted`);
    return updateResourceCheckFlag(ctx, true);
  }

  const subOrgs = await getSubOrgs(entryOrgId, true);
  if (subOrgs?.find(org => org.id === orgId)) {
    logger.debug(`Indirect access to ${orgId} granted via org ${entryOrgId}`);
    return updateResourceCheckFlag(ctx, true);
  }

  logger.debug(`Access denied to org ${orgId}`);
  return updateResourceCheckFlag(ctx, false);
}
