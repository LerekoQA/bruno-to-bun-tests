import { relations } from "drizzle-orm";
import { integer, jsonb, pgTable, serial, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { orgs } from "./orgs";
import { roles } from "./roles";
import { users } from "./users";

export const userOrgRoles = pgTable(
  "user_org_role",
  {
    id: serial().primaryKey(),
    userId: integer()
      .notNull()
      .references(() => users.id),
    orgId: integer()
      .notNull()
      .references(() => orgs.id),
    roleId: integer()
      .notNull()
      .references(() => roles.id),
    meta: jsonb(),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  table => ({
    userOrgRoleUnique: uniqueIndex("user_org_role_uc").on(table.userId, table.orgId, table.roleId),
  }),
);

export const userOrgRolesRelations = relations(userOrgRoles, ({ one }) => ({
  user: one(users, { fields: [userOrgRoles.userId], references: [users.id] }),
  org: one(orgs, { fields: [userOrgRoles.orgId], references: [orgs.id] }),
  role: one(roles, { fields: [userOrgRoles.roleId], references: [roles.id] }),
}));
