import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const jobCardsTable = sqliteTable("job_cards", {
  id: text().primaryKey(),
  orgId: integer().notNull(),
  sensorIdStr: text().notNull(),
  entityId: text().notNull(),
  resultId: text().notNull(),
  eventId: text().notNull(),
  status: text().notNull(),
  type: text().notNull(),
  confidence: real().notNull(),
  severity: real().notNull(),
});

export type JobCard = typeof jobCardsTable.$inferSelect;
