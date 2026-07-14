import { and, eq } from "drizzle-orm";
import type { ModelId } from "../../models/common/modelId";
import { db } from "../index";
import { hubs } from "../schemas/hubs";

export async function countEnabledSiteHubs(siteId: ModelId): Promise<number> {
  return db.$count(hubs, and(eq(hubs.siteId, siteId), eq(hubs.enabled, true)));
}
