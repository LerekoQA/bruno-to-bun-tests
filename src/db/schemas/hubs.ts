import { relations, sql } from "drizzle-orm";
import { boolean, doublePrecision, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";

import { orgs } from "./orgs";

export const hubs = pgTable(
  "hub",
  {
    id: serial().primaryKey(),
    enabled: boolean().notNull().default(false),
    orgId: integer()
      .notNull()
      .references(() => orgs.id),
    orgTree: integer().array().$type<(number | null)[]>().notNull(),
    siteId: integer(),
    hubIdStr: varchar({ length: 50 }).notNull().unique(),
    typeStr: varchar({ length: 50 }).notNull(),
    location: varchar({ length: 256 }).notNull(),
    swArch: text().notNull(),
    swVersion: jsonb(),
    manufacturer: varchar({ length: 50 }).notNull(),
    model: varchar({ length: 50 }),
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    address: text(),
    recoveryPassword: varchar({ length: 128 }),
    maxRecommendedStreams: integer(),
    note: text(),
    meta: jsonb(),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUpdated: timestamp({ withTimezone: true }),
    disabledDate: timestamp({ withTimezone: true }),
    tag: text(),
  },
  table => [uniqueIndex("unique_hub_tag_non_null").on(table.tag).where(sql`${table.tag} IS NOT NULL`)],
);

export const hubsRelations = relations(hubs, ({ one }) => ({
  org: one(orgs, { fields: [hubs.orgId], references: [orgs.id] }),
}));
