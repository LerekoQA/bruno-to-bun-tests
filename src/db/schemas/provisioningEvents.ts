import { integer, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

import { sites } from "./sites";
import { users } from "./users";

export type ProvisioningEventType = "provisioned" | "deprovisioned";

export const provisioningEvent = pgTable("provisioning_events", {
  id: uuid().primaryKey(),
  siteId: integer()
    .notNull()
    .references(() => sites.id),
  clientSubOrgId: integer().notNull(),
  hostname: varchar({ length: 63 }).notNull(),
  fqdn: varchar({ length: 255 }).notNull(),
  eventType: text().$type<ProvisioningEventType>().notNull(),
  provisionedBy: integer()
    .notNull()
    .references(() => users.id),
  created: timestamp(),
});

export type ProvisioningEventInsert = typeof provisioningEvent.$inferInsert;
export type ProvisioningEventSelect = typeof provisioningEvent.$inferSelect;
