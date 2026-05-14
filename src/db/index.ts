import { z } from "@hono/zod-openapi";
import { drizzle } from "drizzle-orm/postgres-js";

import packageDef from "../../package.json";
import { logger } from "../util/logger";
import { sanitizeUrl } from "../util/password";
import { alertEndPoints, alertEndPointsRelations } from "./schemas/alertEndPoints";
import { alertWebUserOrg, alertWebUserOrgRelations } from "./schemas/alertWebUserOrg";
import { alertWebUserRole, alertWebUserRoleRelations } from "./schemas/alertWebUserRole";
import { billingRates } from "./schemas/billingRates";
import { orgs, orgsRelations } from "./schemas/orgs";
import { roles, rolesRelations } from "./schemas/roles";
import { sensors, sensorsRelations } from "./schemas/sensors";
import { sites, sitesRelations } from "./schemas/sites";
import { userOrgRoles, userOrgRolesRelations } from "./schemas/userOrgRoles";
import { hubs, hubsRelations } from "./schemas/hubs";
import { users, usersRelations } from "./schemas/users";
import { dynDnsConfig } from "./schemas/dyndnsConfiguration";
import { provisioningEvent } from "./schemas/provisioningEvents";
import { usageSnapshots } from "./schemas/usageSnapshots";

// Add application name to connection string for metrics
const url = new URL(process.env.DA_DB_CONNECTION_STRING);
if (!url.searchParams.has("application_name")) {
  url.searchParams.set("application_name", packageDef.name);
}

export const db = drizzle(url.toString(), {
  casing: "snake_case",
  logger: z.stringbool().default(false).parse(process.env.DA_DEBUG_SQL),
  schema: {
    users,
    usersRelations,
    alertEndPoints,
    alertEndPointsRelations,
    orgs,
    orgsRelations,
    roles,
    rolesRelations,
    userOrgRoles,
    userOrgRolesRelations,
    alertWebUserOrg,
    alertWebUserOrgRelations,
    alertWebUserRole,
    alertWebUserRoleRelations,
    billingRates,
    sites,
    sitesRelations,
    sensors,
    sensorsRelations,
    hubs,
    hubsRelations,
    dynDnsConfig,
    provisioningEvent,
    usageSnapshots,
  },
});

let dbReady = false;
let lastDbCheck = Date.now();
// DB connection status is stale if it hasn't been checked in the last 5 seconds
const DB_STALE_TIMEOUT = 5000;

async function testConnection() {
  try {
    await db.execute("SELECT 1");
    if (!dbReady) {
    }
    logger.debug("Database connection established", { url: sanitizeUrl(process.env.DA_DB_CONNECTION_STRING) });
    dbReady = true;
  } catch (_error) {
    logger.warn("Database connection failed", { url: sanitizeUrl(process.env.DA_DB_CONNECTION_STRING) });
    dbReady = false;
  }
  lastDbCheck = Date.now();
}

export async function checkDbConnection() {
  if (lastDbCheck + DB_STALE_TIMEOUT < Date.now()) {
    await testConnection();
  }
  return dbReady;
}

testConnection();

export type DB = typeof db;
