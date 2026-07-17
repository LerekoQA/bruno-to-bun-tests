import { and, eq, gte, lte, type SQL } from "drizzle-orm";

import { db } from "..";
import { type ProvisioningEventInsert, provisioningEvent } from "../schemas/provisioningEvents";

export async function insertProvisioningEvent(data: ProvisioningEventInsert) {
  const [created] = await db.insert(provisioningEvent).values(data).returning();
  return created;
}

export async function getProvisioningEvents(clientSubOrgId?: number, siteId?: number, from?: Date, to?: Date) {
  const conditions: (SQL | undefined)[] = [];
  if (clientSubOrgId !== undefined) {
    conditions.push(eq(provisioningEvent.clientSubOrgId, clientSubOrgId));
  }
  if (siteId !== undefined) {
    conditions.push(eq(provisioningEvent.siteId, siteId));
  }
  if (from) {
    conditions.push(gte(provisioningEvent.created, from));
  }
  if (to) {
    conditions.push(lte(provisioningEvent.created, to));
  }

  return await db
    .select()
    .from(provisioningEvent)
    .where(and(...conditions))
    .orderBy(provisioningEvent.created);
}
