import { index, integer, pgTable, text, uuid, varchar } from "drizzle-orm/pg-core";

// Hypertable partitioned by `id` (UUIDv7) on a 1-day chunk interval.
// `filename` is nullable: older rows predate the column and have no clip name to presign.
export const video = pgTable(
  "video",
  {
    id: uuid().primaryKey(),
    eventId: uuid().notNull(),
    sensorId: integer().notNull(),
    siteId: integer().notNull(),
    orgId: integer().notNull(),
    s3Url: text(),
    s3Bucket: varchar(),
    filePath: text(),
    filename: text(),
    videoHeight: integer(),
    videoWidth: integer(),
  },
  table => [
    index("ix_video_event_id").on(table.eventId),
    index("ix_video_sensor_id").on(table.sensorId),
    index("ix_video_site_id").on(table.siteId),
    index("ix_video_org_id").on(table.orgId),
  ],
);

export type VideoRow = typeof video.$inferSelect;
