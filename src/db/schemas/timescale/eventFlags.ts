import { index, integer, jsonb, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

export enum FlaggableType {
  Alert = "alert",
  Event = "event",
  Inference = "inference",
}

// Hypertable partitioned by `id` (UUIDv7) on a 1-day chunk interval.
// Insert to flag, delete to unflag. Readers should treat the most-recent
// row per (flaggable_type, flaggable_id, flag_type) as authoritative —
// duplicates can occur (e.g. silencing an already-flagged alert) and are
// harmless.
export const eventFlags = pgTable(
  "event_flags",
  {
    id: uuid().primaryKey(),
    flaggableType: varchar().notNull(),
    flaggableId: uuid().notNull(),
    flagType: varchar(),
    flagReason: text(),
    flaggedByUsername: varchar(),
    flaggedByUserId: integer(),
    flaggedAt: timestamp({ withTimezone: true }),
    notes: jsonb(),
  },
  table => [index("ix_flags_flaggable").on(table.flaggableType, table.flaggableId)],
);

export type EventFlagRow = typeof eventFlags.$inferSelect;
