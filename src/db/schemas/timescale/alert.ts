import { sql } from "drizzle-orm";
import { boolean, doublePrecision, index, integer, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

// Hypertable partitioned by `id` (UUIDv7) on a 1-day chunk interval.
export const alert = pgTable(
  "alert",
  {
    id: uuid().primaryKey(),
    eventId: uuid().notNull(),
    lastUpdated: timestamp({ withTimezone: true }),
    alertConfigId: integer(),
    triggeredRuleEvals: uuid().array(),
    classLabel: varchar(),
    probability: doublePrecision(),
    message: text(),
    shortMessage: text(),
    timezoneStr: text(),
    sensorId: integer().notNull(),
    siteId: integer().notNull(),
    orgId: integer().notNull(),
    alertImageHeight: integer(),
    alertImageWidth: integer(),
    vfFilename: varchar(),
    vaFilename: varchar(),
    s3Url: text(),
    s3Bucket: varchar(),
    s3UrlSecondary: text(),
    s3BucketSecondary: varchar(),
    filePath: text(),
    firstViewedUsername: varchar(),
    firstViewedUserId: integer(),
    firstViewedTimestamp: timestamp({ withTimezone: true }),
    suppressFlag: boolean(),
    alertGui: boolean(),
    priority: varchar(),
    priorityLevel: integer(),
    priorityReason: text(),
    auraCalloutTag: varchar(),
    auraCalloutStatus: varchar(),
    alertType: varchar(),
    alertConfigType: varchar(),
  },
  table => [
    index("ix_alert_event_id").on(table.eventId),
    index("ix_alert_org_id").on(table.orgId),
    index("ix_alert_site_id").on(table.siteId),
    index("ix_alert_sensor_id").on(table.sensorId),
    index("ix_alert_last_updated_not_null").on(sql`${table.lastUpdated} DESC`).where(sql`${table.lastUpdated} IS NOT NULL`),
  ],
);

export type AlertRow = typeof alert.$inferSelect;
