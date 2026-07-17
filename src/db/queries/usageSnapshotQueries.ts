import { and, eq, gte, lte, type SQL } from "drizzle-orm";

import { db } from "..";
import { usageSnapshots } from "../schemas/usageSnapshots";

export type UsageSnapshotRow = typeof usageSnapshots.$inferInsert;

export async function insertUsageSnapshots(rows: UsageSnapshotRow[], periodStart: Date, periodEnd: Date) {
  return db
    .insert(usageSnapshots)
    .values(rows.map(row => ({ ...row, periodStart, periodEnd })))
    .returning();
}

export async function getUsageSnapshotBySubOrgIdDateRange(clientSubOrgId: number, from?: Date, to?: Date) {
  const conditions: (SQL | undefined)[] = [];
  if (clientSubOrgId !== undefined) {
    conditions.push(eq(usageSnapshots.clientSubOrgId, clientSubOrgId));
  }
  if (from) {
    conditions.push(gte(usageSnapshots.periodStart, from));
  }
  if (to) {
    conditions.push(lte(usageSnapshots.periodEnd, to));
  }

  return await db
    .select()
    .from(usageSnapshots)
    .where(and(...conditions))
    .orderBy(usageSnapshots.periodStart);
}
