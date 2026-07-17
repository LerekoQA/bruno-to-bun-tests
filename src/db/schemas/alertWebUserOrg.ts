import { relations } from "drizzle-orm";
import { integer, jsonb, pgTable, serial, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { orgs } from "./orgs";
import { users } from "./users";

export const alertWebUserOrg = pgTable(
  "alert_web_user_org",
  {
    id: serial().primaryKey(),
    userId: integer()
      .notNull()
      .references(() => users.id),
    orgId: integer()
      .notNull()
      .references(() => orgs.id),
    meta: jsonb(),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  table => ({
    alertWebUserOrgUnique: uniqueIndex("_alert_web_user_org_uc").on(table.userId, table.orgId),
  }),
);

export const alertWebUserOrgRelations = relations(alertWebUserOrg, ({ one }) => ({
  user: one(users, { fields: [alertWebUserOrg.userId], references: [users.id] }),
  org: one(orgs, { fields: [alertWebUserOrg.orgId], references: [orgs.id] }),
}));
