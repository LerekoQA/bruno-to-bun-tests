import { relations } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { sites } from "./sites";

export const ajax = pgTable(
  "ajax",
  {
    id: serial().primaryKey(),
    siteId: integer()
      .notNull()
      .references(() => sites.id),
    ajaxHubId: text().notNull(),
    deepalertHubId: text().notNull(),
    ajaxDevices: jsonb(),
    armStatus: text(),
    armTime: text(),
    enabled: boolean().notNull(),
    meta: jsonb(),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  table => [uniqueIndex("ajax_site_id_ajax_hub_id_key").on(table.siteId, table.ajaxHubId)],
);

export const ajaxRelations = relations(ajax, ({ one }) => ({
  site: one(sites, { fields: [ajax.siteId], references: [sites.id] }),
}));
