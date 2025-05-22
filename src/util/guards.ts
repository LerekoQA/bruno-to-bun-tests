import { and, arrayOverlaps, eq } from "drizzle-orm";
import { db } from "../db";
import { orgs } from "../db/schema.ts";

export const ROOT_ORG_ID = 1;

export async function canAccessOrg(orgId: number, orgClaims: number[]) {
  if (!orgClaims.length) {
    return false;
  }

  // Access to the root org gives access to all orgs
  if (orgClaims.includes(ROOT_ORG_ID)) {
    console.debug(`Access to ${orgId} granted due to root org access`);
    return true;
  }

  // Direct access to the org
  if (orgClaims.includes(orgId)) {
    console.debug(`Direct access to ${orgId} granted`);
    return true;
  }

  // Indirect access to the org
  const validOrgs = await db
    .select({
      id: orgs.id,
      orgTree: orgs.orgTree,
    })
    .from(orgs)
    .where(and(eq(orgs.id, orgId), arrayOverlaps(orgs.orgTree, orgClaims)));

  if (validOrgs?.length) {
    const grantingOrgs: number[] = [];
    for (const org of validOrgs) {
      const indirectOrgs = org.orgTree.filter(orgId => orgClaims.includes(orgId));
      grantingOrgs.push(...indirectOrgs);
    }
    console.debug(`Indirect access to ${orgId} granted via orgs ${grantingOrgs.join(",")}`);
    return true;
  }

  console.debug(`Access denied to org ${orgId}`);
  return false;
}
