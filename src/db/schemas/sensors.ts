import { relations, sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { sites } from "./sites";

export const sensors = pgTable(
  "sensor",
  {
    id: serial().primaryKey(),
    enabled: boolean().notNull().default(true),
    hubId: integer().notNull(), // TODO: add foreign key reference to hub table when created
    siteId: integer()
      .notNull()
      .references(() => sites.id),
    sensorIdStr: varchar({ length: 50 }).notNull().unique(),
    humanName: varchar({ length: 512 }).notNull(),
    billingStartDate: timestamp({ withTimezone: true }),
    dateForDeactivation: timestamp({ withTimezone: true }),
    config: jsonb(),
    meta: jsonb(),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
    disabledDate: timestamp({ withTimezone: true }),
    maxResolution: text(),
    advancedAlertZones: jsonb(),
    environment: text(),
    ptz: boolean(),
    muteUntil: timestamp({ withTimezone: true }),
    muteReason: text(),
    tag: text(),
    fetchEnabled: boolean(),
    parentSensorId: integer(),
    sensorType: text().default("camera"),
    // UUID identity in the TIDEO registry (tideo_entity); links job_card/tideo_* hypertables back to this sensor.
    entityId: uuid(),
    // What the camera advertised on its last RTSP DESCRIBE; null means never probed.
    rtspDescribe: jsonb(),
    talkbackEnabled: boolean().notNull().default(false),
  },
  table => [
    index("idx_sensor_hub_id").on(table.hubId),
    index("idx_sensor_site_id").on(table.siteId),
    uniqueIndex("unique_tag_non_null").on(table.tag).where(sql`${table.tag} IS NOT NULL`),
  ],
);

export const sensorsRelations = relations(sensors, ({ one }) => ({
  site: one(sites, { fields: [sensors.siteId], references: [sites.id] }),
  parentSensor: one(sensors, { fields: [sensors.parentSensorId], references: [sensors.id] }),
}));

// Columns to return by default when listing sensors
export const defaultReturningSensorColumns = {
  id: sensors.id,
  enabled: sensors.enabled,
  hubId: sensors.hubId,
  siteId: sensors.siteId,
  sensorIdStr: sensors.sensorIdStr,
  humanName: sensors.humanName,
  created: sensors.created,
  lastUpdated: sensors.lastUpdated,
  ptz: sensors.ptz,
  muteUntil: sensors.muteUntil,
  muteReason: sensors.muteReason,
  tag: sensors.tag,
  parentSensorId: sensors.parentSensorId,
  sensorType: sensors.sensorType,
  // Cloud integrations (DoLynk, HikPartnerPro) and Nx Witness stream via their platform;
  // everything else needs a local RTSP IP so the
  // streaming server has something to proxy. Lets the UI disable "Watch live" up-front.
  isRtspStreamable: sql<boolean>`(${sensors.tag} LIKE 'dolynk:%' OR ${sensors.tag} LIKE 'nx:%' OR (${sensors.config}->>'camera_rtsp_ip') <> '') IS TRUE`,
  // Separate from talkbackEnabled: Command needs both, the admin console needs only this.
  // jsonb_typeof, not IS NOT NULL — an absent backchannel is stored as JSON null.
  talkbackCapable: sql<boolean>`(jsonb_typeof(${sensors.rtspDescribe}->'backchannel') = 'object') IS TRUE`,
  talkbackEnabled: sensors.talkbackEnabled,
};
