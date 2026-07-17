import { relations } from "drizzle-orm";
import { integer, jsonb, pgTable, serial, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { roles } from "./roles";
import { users } from "./users";

export const alertWebUserRole = pgTable(
  "alert_web_user_role",
  {
    id: serial().primaryKey(),
    userId: integer()
      .notNull()
      .references(() => users.id),
    roleId: integer()
      .notNull()
      .references(() => roles.id),
    meta: jsonb(),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  table => ({
    alertWebUserRoleUnique: uniqueIndex("_alert_web_user_role_uc").on(table.userId, table.roleId),
  }),
);

export const alertWebUserRoleRelations = relations(alertWebUserRole, ({ one }) => ({
  user: one(users, { fields: [alertWebUserRole.userId], references: [users.id] }),
  role: one(roles, { fields: [alertWebUserRole.roleId], references: [roles.id] }),
}));
