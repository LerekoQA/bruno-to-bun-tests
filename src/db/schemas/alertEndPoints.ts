import { relations } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, serial, timestamp, varchar } from "drizzle-orm/pg-core";

import { sites } from "./sites";

export const alertEndPoints = pgTable(
  "alert_end_point",
  {
    id: serial().primaryKey(),
    enabled: boolean().notNull().default(true),
    endPointType: varchar({ length: 128 }).notNull(),
    name: varchar({ length: 128 }),
    meta: jsonb(),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
    disabledDate: timestamp({ withTimezone: true }),
    siteId: integer()
      .notNull()
      .references(() => sites.id),
  },
  table => [index("idx_alert_end_point_site_id").on(table.siteId)],
);

export const alertEndPointsRelations = relations(alertEndPoints, ({ one }) => ({
  site: one(sites, { fields: [alertEndPoints.siteId], references: [sites.id] }),
}));
