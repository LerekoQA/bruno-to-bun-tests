import { integer, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

import { sites } from "./sites";

export type DynDnsStatus = "pending" | "active" | "failed" | "deprovisioned";

export const dynDnsConfig = pgTable("dyndns_configuration", {
  id: uuid().primaryKey(),
  siteId: integer()
    .notNull()
    .references(() => sites.id),
  hostname: varchar({ length: 63 }).notNull(),
  fqdn: varchar({ length: 255 }).notNull(),
  ddnsUsername: varchar({ length: 255 }).notNull(),
  ddnsPasswordEnc: varchar({ length: 255 }).notNull(),
  status: text().$type<DynDnsStatus>().notNull(),
  lastIp: varchar({ length: 45 }),
  created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
});

export type DynDnsConfigInsert = typeof dynDnsConfig.$inferInsert;
export type DynDnsConfigSelect = typeof dynDnsConfig.$inferSelect;
