import { relations } from "drizzle-orm";

import { orgs, roles, userOrgRoles, users } from "./schema";

export const usersRelations = relations(users, ({ many }) => ({
  userOrgRoles: many(userOrgRoles),
}));

export const orgsRelations = relations(orgs, ({ many }) => ({
  userOrgRoles: many(userOrgRoles),
}));

export const rolesRelations = relations(roles, ({ many }) => ({
  userOrgRoles: many(userOrgRoles),
}));

export const userOrgRolesRelations = relations(userOrgRoles, ({ one }) => ({
  user: one(users, { fields: [userOrgRoles.userId], references: [users.id] }),
  org: one(orgs, { fields: [userOrgRoles.orgId], references: [orgs.id] }),
  role: one(roles, { fields: [userOrgRoles.roleId], references: [roles.id] }),
}));
