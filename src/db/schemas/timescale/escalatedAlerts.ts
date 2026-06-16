import { index, integer, pgTable, uuid } from "drizzle-orm/pg-core";

// Currently-escalated alerts; maintained transactionally at the app level on escalate/resolve.
export const escalatedAlerts = pgTable(
  "escalated_alerts",
  {
    id: uuid().primaryKey(),
    reviewId: uuid().notNull(),
    orgId: integer().notNull(),
    siteId: integer().notNull(),
    sensorId: integer().notNull(),
  },
  table => [
    index("ix_escalated_alerts_org_id").on(table.orgId),
    index("ix_escalated_alerts_site").on(table.siteId),
    index("ix_escalated_alerts_sensor_id").on(table.sensorId),
  ],
);

export type EscalatedAlertRow = typeof escalatedAlerts.$inferSelect;
