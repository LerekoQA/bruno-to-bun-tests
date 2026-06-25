import { index, integer, jsonb, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

// Per-site health checks, indexed ~every minute by the health indexer. Hypertable partitioned by
// `id` (UUIDv7) on a 7-day chunk interval — same pattern as `alert`. Owned/written by the indexer
// service; declared here only for type-safe reads (excluded from drizzle-kit migrations via
// drizzle.config tablesFilter).
//
// `metrics` is a jsonb breakdown: `{ hubs: [...], sensors: [{ id, overall_indicator }, ...] }`. The
// per-sensor `overall_indicator` (ok|warning|error) is the pre-computed status the UI shows per camera
// — see src/models/sensorHealth.ts for the parse.
export const siteHealth = pgTable(
  "site_health",
  {
    id: uuid().primaryKey(),
    siteId: integer().notNull(),
    checkTimestamp: timestamp({ withTimezone: true }),
    overallIndicator: varchar(),
    messageId: text(),
    metrics: jsonb(),
  },
  table => [index("ix_site_health_site_id").on(table.siteId)],
);

export type SiteHealthRow = typeof siteHealth.$inferSelect;
