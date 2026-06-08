import { index, integer, jsonb, pgTable, real, smallint, text, uuid, varchar } from "drizzle-orm/pg-core";

// Hypertable partitioned by `id` (UUIDv7) on a 1-day chunk interval.
export const inference = pgTable(
  "inference",
  {
    id: uuid().primaryKey(),
    eventId: uuid().notNull(),
    classifier: varchar().notNull(),
    recordType: varchar().notNull(),
    sensorId: integer().notNull(),
    siteId: integer().notNull(),
    orgId: integer().notNull(),
    vfFilename: varchar(),
    vfImageHeight: integer(),
    vfImageWidth: integer(),
    s3Url: text(),
    s3Bucket: varchar(),
    filePath: text(),
    startByte: integer(),
    endByte: integer(),
    objectDetections: jsonb(),
    vehicleRecognitions: jsonb(),
    llmResult: jsonb(),
    detectionClasses: text().array(),
    detectionProbabilities: real().array(),
    detectionBoxes: smallint().array(),
  },
  table => [
    index("ix_inference_event_id").on(table.eventId),
    index("ix_inference_org_id").on(table.orgId),
    index("ix_inference_site_id").on(table.siteId),
    index("ix_inference_sensor_id").on(table.sensorId),
    index("ix_inference_classifier").on(table.classifier),
  ],
);

export type InferenceRow = typeof inference.$inferSelect;
