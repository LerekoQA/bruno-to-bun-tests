import { integer, pgTable, serial, timestamp } from "drizzle-orm/pg-core";

export const usageSnapshots = pgTable("usage_snapshots", {
  id: serial().primaryKey(),
  clientSubOrgId: integer().notNull(),
  periodStart: timestamp({ withTimezone: true }).notNull(),
  periodEnd: timestamp({ withTimezone: true }).notNull(),
  activeHostnameCount: integer().notNull(),
  created: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
