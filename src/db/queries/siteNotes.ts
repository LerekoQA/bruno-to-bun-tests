import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";

import type { ModelId } from "../../models/common/modelId";
import { db } from "../index";
import { siteNoteReturnColumns, siteNotes } from "../schemas/siteNotes";

export async function getSiteNotes(siteId: ModelId, window?: { startDate?: Date; endDate?: Date }) {
  const conditions: SQL[] = [eq(siteNotes.siteId, siteId)];

  if (window?.startDate) {
    conditions.push(gte(siteNotes.created, window.startDate));
  }

  if (window?.endDate) {
    conditions.push(lte(siteNotes.created, window.endDate));
  }

  return db
    .select(siteNoteReturnColumns)
    .from(siteNotes)
    .where(and(...conditions))
    .orderBy(desc(siteNotes.created));
}

export async function createSiteNote(note: { siteId: ModelId; sensorId?: ModelId | null; userId: ModelId; text: string }) {
  const [row] = await db.insert(siteNotes).values(note).returning(siteNoteReturnColumns);
  return row;
}
