import { and, arrayOverlaps, eq } from "drizzle-orm";
import type { ModelId } from "../../models/common/modelId";
import { db } from "../index";
import { billingRates } from "../schemas/billingRates";
import { orgs } from "../schemas/orgs";
import { sites } from "../schemas/sites";
import { arrayRemoveNulls } from "../utils";
import { hasEnabledWebEndPoint } from "./alertEndPoints";

export async function getVmsSites(orgIds: ModelId[]) {
  if (!orgIds.length) {
    return [];
  }
  return db
    .select({
      siteId: sites.id,
      name: sites.name,
      enabled: sites.enabled,
      timezoneStr: sites.timezoneStr,
      orgId: sites.orgId,
      orgName: orgs.name,
      orgTree: arrayRemoveNulls(sites.orgTree),
      productName: billingRates.product,
      meta: sites.meta,
    })
    .from(sites)
    .innerJoin(orgs, eq(sites.orgId, orgs.id))
    .leftJoin(billingRates, eq(sites.billingRateId, billingRates.id))
    .where(and(eq(sites.enabled, true), arrayOverlaps(sites.orgTree, orgIds), hasEnabledWebEndPoint));
}
