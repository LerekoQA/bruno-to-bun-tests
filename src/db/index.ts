import { drizzle } from "drizzle-orm/postgres-js";

import { orgs, orgsRelations } from "./schemas/orgs";
import { roles, rolesRelations } from "./schemas/roles";
import { userOrgRoles, userOrgRolesRelations } from "./schemas/userOrgRoles";
import { users, usersRelations } from "./schemas/users";

export const db = drizzle(process.env.DA_DB_CONNECTION_STRING, {
  casing: "snake_case",
  logger: true,
  schema: { users, usersRelations, orgs, orgsRelations, roles, rolesRelations, userOrgRoles, userOrgRolesRelations },
});

export type DB = typeof db;
