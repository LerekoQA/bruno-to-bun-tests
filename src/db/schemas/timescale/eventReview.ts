import { index, integer, jsonb, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

export enum ReviewableType {
  Alert = "alert",
  Event = "event",
}

// Hypertable partitioned by `id` (UUIDv7) on a 1-day chunk interval.
// One row per status change; latest row for an alert is the current review.
export const eventReview = pgTable(
  "event_review",
  {
    id: uuid().primaryKey(),
    reviewableType: varchar().notNull(),
    reviewableId: uuid().notNull(),
    reviewStatus: varchar(),
    reviewUserId: integer(),
    reviewUsername: varchar(),
    reviewTimestamp: timestamp({ withTimezone: true }),
    reviewLogs: jsonb(),
  },
  table => [index("ix_review_reviewable").on(table.reviewableType, table.reviewableId)],
);

export type EventReviewRow = typeof eventReview.$inferSelect;
