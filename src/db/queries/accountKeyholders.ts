import { and, asc, between, eq, max, sql } from "drizzle-orm";

import type { ModelId } from "@/models/common/modelId";

import { db } from "..";
import {
  type AccountKeyholderCreateDto,
  type AccountKeyholderUpdateDto,
  accountKeyholderReturnColumns,
  accountKeyholders,
} from "../schemas/accountKeyholders";

export async function getAccountKeyholders(siteId: ModelId) {
  return db
    .select(accountKeyholderReturnColumns)
    .from(accountKeyholders)
    .where(eq(accountKeyholders.siteId, siteId))
    .orderBy(asc(accountKeyholders.priority), asc(accountKeyholders.id));
}

export async function getAccountKeyholderById(id: ModelId) {
  const [row] = await db.select(accountKeyholderReturnColumns).from(accountKeyholders).where(eq(accountKeyholders.id, id));
  return row;
}

export async function getAccountKeyholderSecrets(id: ModelId) {
  const [row] = await db
    .select({
      id: accountKeyholders.id,
      siteId: accountKeyholders.siteId,
      passcode: accountKeyholders.passcode,
      duressPasscode: accountKeyholders.duressPasscode,
    })
    .from(accountKeyholders)
    .where(eq(accountKeyholders.id, id));
  return row;
}

async function getMaxSitePriority(siteId: ModelId) {
  const [row] = await db
    .select({ max: max(accountKeyholders.priority) })
    .from(accountKeyholders)
    .where(eq(accountKeyholders.siteId, siteId));
  return row?.max ?? 0;
}

export async function createAccountKeyholder(holder: AccountKeyholderCreateDto & { siteId: ModelId }) {
  // New keyholders join the end of the site's call order
  const maxPriority = await getMaxSitePriority(holder.siteId);
  const [row] = await db
    .insert(accountKeyholders)
    .values({ ...holder, priority: maxPriority + 1 })
    .returning(accountKeyholderReturnColumns);
  return row;
}

export async function reorderAccountKeyholder(siteId: ModelId, sourceId: ModelId, targetId: ModelId) {
  return db.transaction(async tx => {
    const rows = await tx
      .select({ id: accountKeyholders.id, priority: accountKeyholders.priority })
      .from(accountKeyholders)
      .where(eq(accountKeyholders.siteId, siteId));

    const from = rows.find(row => row.id === sourceId)?.priority;
    const to = rows.find(row => row.id === targetId)?.priority;

    if (from !== undefined && to !== undefined && from !== to) {
      await tx
        .update(accountKeyholders)
        .set({
          priority: sql`CASE
            WHEN ${accountKeyholders.id} = ${sourceId} THEN ${to}
            WHEN ${to} > ${from} THEN ${accountKeyholders.priority} - 1
            ELSE ${accountKeyholders.priority} + 1
          END`,
        })
        .where(and(eq(accountKeyholders.siteId, siteId), between(accountKeyholders.priority, Math.min(from, to), Math.max(from, to))));
    }

    return tx
      .select(accountKeyholderReturnColumns)
      .from(accountKeyholders)
      .where(eq(accountKeyholders.siteId, siteId))
      .orderBy(asc(accountKeyholders.priority), asc(accountKeyholders.id));
  });
}

export async function updateAccountKeyholder(id: ModelId, holder: AccountKeyholderUpdateDto) {
  const [row] = await db.update(accountKeyholders).set(holder).where(eq(accountKeyholders.id, id)).returning(accountKeyholderReturnColumns);
  return row;
}

export async function deleteAccountKeyholder(id: ModelId) {
  await db.delete(accountKeyholders).where(eq(accountKeyholders.id, id));
}
