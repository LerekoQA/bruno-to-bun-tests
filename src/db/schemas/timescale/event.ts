import { boolean, index, integer, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

// Hypertable partitioned by `id` (UUIDv7) on a 1-day chunk interval.
export const event = pgTable(
  "event",
  {
    id: uuid().primaryKey(),
    trackId: varchar().notNull(),
    sensorEvent: timestamp({ withTimezone: true }).notNull(),
    lastUpdated: timestamp({ withTimezone: true }),
    alert: boolean().notNull(),
    sensorId: integer().notNull(),
    siteId: integer().notNull(),
    orgId: integer().notNull(),
    nativeWidth: integer(),
    nativeHeight: integer(),
    nativeDepth: integer(),
    alertConfigIds: integer().array(),
    alertConfigTypes: text().array(),
    alertConfigTypesAlerted: text().array(),
  },
  table => [
    index("ix_event_track_id").on(table.trackId),
    index("ix_event_org_id").on(table.orgId),
    index("ix_event_site_id").on(table.siteId),
    index("ix_event_sensor_id").on(table.sensorId),
    index("ix_event_alert").on(table.alert),
    index("ix_event_alert_config_types").using("gin", table.alertConfigTypes),
  ],
);

export type EventRow = typeof event.$inferSelect;
