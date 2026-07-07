import { z } from "@hono/zod-openapi";
import { drizzle } from "drizzle-orm/postgres-js";

import packageDef from "../../package.json";
import { createConnectionCheck } from "./connectionCheck";
import { alertEndPoints, alertEndPointsRelations } from "./schemas/alertEndPoints";
import { alertWebUserOrg, alertWebUserOrgRelations } from "./schemas/alertWebUserOrg";
import { alertWebUserRole, alertWebUserRoleRelations } from "./schemas/alertWebUserRole";
import { billingRates } from "./schemas/billingRates";
import { feature } from "./schemas/feature";
import { featureRestriction } from "./schemas/featureRestriction";
import { accountKeyholders, accountKeyholdersRelations } from "./schemas/accountKeyholders";
import { orgs, orgsRelations } from "./schemas/orgs";
import { roles, rolesRelations } from "./schemas/roles";
import { sensors, sensorsRelations } from "./schemas/sensors";
import { siteNotes, siteNotesRelations } from "./schemas/siteNotes";
import { sites, sitesRelations } from "./schemas/sites";
import { userOrgRoles, userOrgRolesRelations } from "./schemas/userOrgRoles";
import { hubs, hubsRelations } from "./schemas/hubs";
import { users, usersRelations } from "./schemas/users";
import { dynDnsConfig } from "./schemas/dyndnsConfiguration";
import { dolynkOrgLogin } from "./schemas/dolynkOrgLogin";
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
    feature,
    featureRestriction,
    sites,
    sitesRelations,
    sensors,
    sensorsRelations,
    siteNotes,
    siteNotesRelations,
    accountKeyholders,
    accountKeyholdersRelations,
    hubs,
    hubsRelations,
    dynDnsConfig,
    dolynkOrgLogin,
    provisioningEvent,
    usageSnapshots,
  },
});

export const checkDbConnection = createConnectionCheck(db, "Database", process.env.DA_DB_CONNECTION_STRING);

export type DB = typeof db;
