import { jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";

// TimescaleDB hypertable — observed media for a tideo event (SceneIQ scene image in S3 at s3_key).
// Joined to tideo_result on event_id; not every event has an observation row.
export const tideoObservation = pgTable("tideo_observation", {
  id: uuid().primaryKey(),
  eventId: uuid().notNull(),
  entityId: uuid().notNull(),
  observationType: text().notNull(),
  s3Bucket: text(),
  s3Key: text(),
  data: jsonb(),
});
