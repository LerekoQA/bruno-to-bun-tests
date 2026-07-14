import { doublePrecision, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// TimescaleDB hypertable partitioned by `id` (UUIDv7) on a 1-week chunk interval.
// SceneIQ work item written by the RSG async writer. status: created | active | replaced.
export const jobCard = pgTable("job_card", {
  id: uuid().primaryKey(),
  entityId: uuid().notNull(),
  resultId: uuid().notNull(),
  status: text().notNull(),
  type: text().notNull(),
  severity: doublePrecision().notNull(),
  confidence: doublePrecision().notNull(),
  orgId: integer().notNull(),
  unpauseAt: timestamp({ withTimezone: true }),
  s3Bucket: text(),
  s3Key: text(),
  imageWidth: integer(),
  imageHeight: integer(),
  description: text(),
  notes: text(),
  // Zone[] JSON, set by the apply action. Not yet on staging - pending Michael's migration.
  applied: jsonb(),
});
