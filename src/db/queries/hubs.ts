import { and, eq } from "drizzle-orm";

import type { ModelId } from "@/models/common/modelId";

import { db } from "..";
import { hubs } from "../schemas/hubs";

export async function countEnabledSiteHubs(siteId: ModelId): Promise<number> {
  return db.$count(hubs, and(eq(hubs.siteId, siteId), eq(hubs.enabled, true)));
}

export async function getHubBySiteId(siteId: ModelId) {
  const [hub] = await db.select({ hubIdStr: hubs.hubIdStr }).from(hubs).where(eq(hubs.siteId, siteId));
  return hub;
}
