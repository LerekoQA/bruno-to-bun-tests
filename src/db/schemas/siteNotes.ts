import { z } from "@hono/zod-openapi";
import { relations } from "drizzle-orm";
import { index, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

import { sensors } from "./sensors";
import { sites } from "./sites";
import { users } from "./users";
import { ModelIdSchema } from "../../models/common/modelId";
import { safeHtmlString } from "../../models/common/html";

export const SITE_NOTE_MAX_LENGTH = 500;

export const siteNotes = pgTable(
  "site_note",
  {
    id: serial().primaryKey(),
    siteId: integer()
      .notNull()
      .references(() => sites.id),
    sensorId: integer().references(() => sensors.id),
    userId: integer()
      .notNull()
      .references(() => users.id),
    text: text().notNull(),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  table => [index("idx_site_note_site_id").on(table.siteId)],
);

export const siteNotesRelations = relations(siteNotes, ({ one }) => ({
  site: one(sites, { fields: [siteNotes.siteId], references: [sites.id] }),
  sensor: one(sensors, { fields: [siteNotes.sensorId], references: [sensors.id] }),
  user: one(users, { fields: [siteNotes.userId], references: [users.id] }),
}));

export const siteNoteCreateDtoSchema = z.object({
  text: safeHtmlString(SITE_NOTE_MAX_LENGTH),
  sensorId: ModelIdSchema.nullish(),
});

export const siteNoteReturnColumns = {
  userId: siteNotes.userId,
  created: siteNotes.created,
  siteId: siteNotes.siteId,
  sensorId: siteNotes.sensorId,
  text: siteNotes.text,
};

export type SiteNoteCreateDto = z.infer<typeof siteNoteCreateDtoSchema>;
