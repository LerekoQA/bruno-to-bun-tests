import { integer, jsonb, pgTable, serial, text } from "drizzle-orm/pg-core";

import { sites } from "./sites";

export const wireguard = pgTable("wireguard", {
  id: serial().primaryKey(),
  siteId: integer()
    .notNull()
    .references(() => sites.id),
  address: text().notNull(),
  clientPublicKey: text().notNull(),
  endpoint: text().notNull(),
  allowedIps: text().notNull(),
  persistentKeepalive: integer().notNull().default(25),
  deviceType: text().notNull(),
  subnetMappings: jsonb(),
});
