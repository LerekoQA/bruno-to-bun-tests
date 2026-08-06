import { z } from "@hono/zod-openapi";
import { relations, sql } from "drizzle-orm";
import { boolean, doublePrecision, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { createSchemaFactory } from "drizzle-zod";

import { siteAuraEnabledExpr, siteEmailExportRecipientsExpr, siteMuteUntilExpr, siteTelegramEnabledExpr } from "../selects/sites";
import { arrayRemoveNulls } from "../utils";
import { billingRates } from "./billingRates";
import { orgs } from "./orgs";
import { sensors } from "./sensors";

export const sites = pgTable(
  "site",
  {
    id: serial().primaryKey(),
    enabled: boolean().notNull().default(true),

    orgId: integer()
      .notNull()
      .references(() => orgs.id),
    orgTree: integer().array().$type<(number | null)[]>().notNull(),
    name: varchar({ length: 256 }).notNull(),
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    address: text(),
    tag: text(),

    billingRateId: integer().notNull(), // TODO: update to foreign key of billing rate table
    billingStartDate: timestamp({ withTimezone: true }).notNull(),
    dateForDeactivation: timestamp({ withTimezone: true }),
    activeDynDns: boolean().default(false),
    requestDynDns: boolean().default(false),
    dynDnsDomain: varchar({ length: 256 }),
    dynDnsUsername: varchar({ length: 256 }),
    dynDnsPassword: varchar({ length: 256 }),

    note: text(),
    meta: jsonb().$type<Record<string, unknown>>(),
    defaultAlertConfigs: jsonb(),

    disabledDate: timestamp({ withTimezone: true }),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),

    timezoneStr: text().notNull(),
    animatedClips: boolean().notNull().default(true),
    armMode: text().default("scheduled"),
    alertIqEnabled: boolean().notNull().default(false),
  },
  table => [
    uniqueIndex("_site_org_tree_name_uc").on(table.orgTree, table.name),
    uniqueIndex("unique_site_tag_non_null").on(table.tag).where(sql`${table.tag} IS NOT NULL`),
  ],
);

export const sitesRelations = relations(sites, ({ one, many }) => ({
  org: one(orgs, { fields: [sites.orgId], references: [orgs.id] }),
  billingRate: one(billingRates, { fields: [sites.billingRateId], references: [billingRates.id] }),
  sensors: many(sensors),
}));

const { createInsertSchema, createUpdateSchema } = createSchemaFactory({
  zodInstance: z,
  coerce: { date: true },
});

// Not all fields can be set on create or update
export const siteUpdateDtoSchema = createUpdateSchema(sites).pick({
  enabled: true,
  name: true,
  latitude: true,
  longitude: true,
  address: true,
  tag: true,
  billingRateId: true,
  billingStartDate: true,
  note: true,
  meta: true,
  defaultAlertConfigs: true,
});

export const siteCreateDtoSchema = createInsertSchema(sites).pick({
  orgId: true,
  name: true,
  latitude: true,
  longitude: true,
  address: true,
  tag: true,
  billingRateId: true,
  billingStartDate: true,
  note: true,
  meta: true,
  defaultAlertConfigs: true,
});

export const siteMetaDetails = z.object({
  phone: z.string().nullish(),
  alternativePhone: z.string().nullish(),
  policePhone: z.string().nullish(),
  firePhone: z.string().nullish(),
  disableCloudHealthCheck: z.boolean().nullish(),
});

export const siteDetailsUpdateDtoSchema = siteMetaDetails.extend({
  name: z.string().min(1),
  address: z.string().nullish(),
  timezone: z.string().min(1),
  notes: z.string().nullish(),
});

export const defaultReturningSiteColumns = {
  id: sites.id,
  enabled: sites.enabled,
  orgId: sites.orgId,
  orgTree: arrayRemoveNulls(sites.orgTree),
  name: sites.name,
  latitude: sites.latitude,
  longitude: sites.longitude,
  address: sites.address,
  tag: sites.tag,
  billingRateId: sites.billingRateId,
  billingStartDate: sites.billingStartDate,
  timezoneStr: sites.timezoneStr,
  armMode: sites.armMode,
  created: sites.created,
  lastUpdated: sites.lastUpdated,
  disabledDate: sites.disabledDate,
};

export const vmsSiteListColumns = () => ({
  siteId: sites.id,
  name: sites.name,
  enabled: sites.enabled,
  timezoneStr: sites.timezoneStr,
  orgId: sites.orgId,
  orgName: orgs.name,
  orgTree: arrayRemoveNulls(sites.orgTree),
  productName: billingRates.product,
  muteUntil: siteMuteUntilExpr(),
  emailExportRecipients: siteEmailExportRecipientsExpr(),
  telegramEnabled: siteTelegramEnabledExpr(),
  auraEnabled: siteAuraEnabledExpr(),
  alertIqEnabled: sites.alertIqEnabled,
});

export type SiteUpdateDto = z.infer<typeof siteUpdateDtoSchema>;
export type SiteCreateDto = z.infer<typeof siteCreateDtoSchema>;
export type SiteMetaDetails = z.infer<typeof siteMetaDetails>;
export type SiteDetailsUpdateDto = z.infer<typeof siteDetailsUpdateDtoSchema>;
