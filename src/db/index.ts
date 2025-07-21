import { drizzle } from "drizzle-orm/postgres-js";
import { z } from "zod";

import { logger } from "../util/logger";
import { orgs, orgsRelations } from "./schemas/orgs";
import { roles, rolesRelations } from "./schemas/roles";
import { userOrgRoles, userOrgRolesRelations } from "./schemas/userOrgRoles";
import { users, usersRelations } from "./schemas/users";

export const db = drizzle(process.env.DA_DB_CONNECTION_STRING, {
  casing: "snake_case",
  logger: z.stringbool().default(false).parse(process.env.DA_DEBUG_SQL),
  schema: { users, usersRelations, orgs, orgsRelations, roles, rolesRelations, userOrgRoles, userOrgRolesRelations },
});

export let dbReady = false;

async function testConnection() {
  db.execute("SELECT 1")
    .then(() => {
      if (!dbReady) {
        logger.info(`Database connection to ${process.env.DA_DB_CONNECTION_STRING} established`);
      }
      dbReady = true;
    })
    .catch(() => {
      logger.warn(`Database connection to ${process.env.DA_DB_CONNECTION_STRING} failed`);
      dbReady = false;
    });
}

testConnection();
setInterval(testConnection, 30000);

export type DB = typeof db;
