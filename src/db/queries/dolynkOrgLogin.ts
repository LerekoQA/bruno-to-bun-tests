import { eq, or } from "drizzle-orm";
import { ROOT_ORG_ID } from "../../guards/shared";
import type { ModelId } from "../../models/common/modelId";
import type { DolynkLoginRow } from "../../monitoringRequests/dolynkGroups";
import { db } from "../index";
import { dolynkOrgLogin } from "../schemas/dolynkOrgLogin";
import { orgs } from "../schemas/orgs";
import { orgTreeScope } from "../utils";

export async function getDolynkLoginForOrg(orgId: ModelId) {
  const [credentials] = await db.select().from(dolynkOrgLogin).where(eq(dolynkOrgLogin.orgId, orgId));
  return credentials;
}

// One row per dolynk_org_login whose org is orgId (or in its subtree when includeSubOrgs).
export async function getDolynkLoginRows(orgId: ModelId, includeSubOrgs: boolean): Promise<DolynkLoginRow[]> {
  const scope = includeSubOrgs
    ? orgId === ROOT_ORG_ID
      ? undefined
      : or(eq(orgs.id, orgId), orgTreeScope(orgs.orgTree, orgId))
    : eq(orgs.id, orgId);

  return db
    .select({
      orgId: dolynkOrgLogin.orgId,
      orgName: orgs.name,
      companyEmail: dolynkOrgLogin.companyEmail,
      password: dolynkOrgLogin.password,
    })
    .from(dolynkOrgLogin)
    .innerJoin(orgs, eq(dolynkOrgLogin.orgId, orgs.id))
    .where(scope);
}
