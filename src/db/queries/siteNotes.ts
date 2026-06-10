import { desc, eq } from "drizzle-orm";

import type { ModelId } from "../../models/common/modelId";
import { db } from "../index";
import { siteNoteReturnColumns, siteNotes } from "../schemas/siteNotes";

export async function getSiteNotes(siteId: ModelId) {
  return db.select(siteNoteReturnColumns).from(siteNotes).where(eq(siteNotes.siteId, siteId)).orderBy(desc(siteNotes.created));
}

export async function createSiteNote(note: { siteId: ModelId; sensorId?: ModelId | null; userId: ModelId; text: string }) {
  const [row] = await db.insert(siteNotes).values(note).returning(siteNoteReturnColumns);
  return row;
}
