import { index, integer, jsonb, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

export const userActivity = pgTable(
  "user_activity",
  {
    id: uuid().primaryKey(),
    lastUpdated: timestamp({ withTimezone: true }).$defaultFn(() => new Date()),
    byUserId: integer(),
    byUsername: varchar(),
    byEntryOrgId: integer(),
    system: varchar(),
    actionType: varchar(),
    orgId: integer(),
    siteId: integer(),
    hubId: integer(),
    sensorId: integer(),
    userId: integer(),
    username: varchar(),
    alertEndPointId: integer(),
    alertEndPointType: varchar(),
    alertConfigId: integer(),
    reportGroupId: integer(),
    reportId: integer(),
    activityDetail: jsonb(),
  },
  table => [
    index("ix_user_activity_org_id").on(table.orgId),
    index("ix_user_activity_site_id").on(table.siteId),
    index("ix_user_activity_sensor_id").on(table.sensorId),
  ],
);

export type UserActivityRow = typeof userActivity.$inferSelect;
