import { z } from "@hono/zod-openapi";
import { relations, sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, serial, smallint, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { createSchemaFactory } from "drizzle-zod";

import { arrayRemoveNulls } from "../utils";
import { sites } from "./sites";
import { userOrgRoles } from "./userOrgRoles";

export const orgs = pgTable(
  "org",
  {
    id: serial().primaryKey(),
    enabled: boolean().notNull().default(true),
    parentOrgId: integer(),
    orgLevel: smallint().notNull().default(0),
    orgTree: integer().array().$type<(number | null)[]>().notNull().unique().default(sql`ARRAY_FILL(NULL::INTEGER, ARRAY[15])`),
    name: varchar({ length: 512 }).notNull(),
    typeStr: varchar({ length: 50 }),
    tag: text(),
    meta: jsonb(),
    logo: jsonb(),
    defaultAlertConfigs: jsonb(),
    disabledDate: timestamp({ withTimezone: true }),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
  },
  table => [
    uniqueIndex("org_org_tree_key").on(table.orgTree),
    uniqueIndex("unique_org_tag_non_null").on(table.tag).where(sql`${table.tag} IS NOT NULL`),
    index("ix_org_parent_org_id").on(table.parentOrgId),
  ],
);

export const orgsRelations = relations(orgs, ({ many, one }) => ({
  userOrgRoles: many(userOrgRoles),
  sites: many(sites),
  parentOrg: one(orgs, {
    fields: [orgs.parentOrgId],
    references: [orgs.id],
  }),
  childOrgs: many(orgs),
}));

const { createInsertSchema, createUpdateSchema } = createSchemaFactory({
  zodInstance: z,
  coerce: { date: true },
});

// Not all fields can be set on create or update
export const orgUpdateDtoSchema = createUpdateSchema(orgs).pick({
  enabled: true,
  name: true,
  typeStr: true,
  tag: true,
  meta: true,
  logo: true,
  defaultAlertConfigs: true,
});

export const orgCreateDtoSchema = createInsertSchema(orgs).pick({
  name: true,
  typeStr: true,
  tag: true,
  meta: true,
  logo: true,
  defaultAlertConfigs: true,
});

export const defaultReturningOrgColumns = {
  id: orgs.id,
  enabled: orgs.enabled,
  parentOrgId: orgs.parentOrgId,
  orgLevel: orgs.orgLevel,
  orgTree: arrayRemoveNulls(orgs.orgTree),
  name: orgs.name,
  typeStr: orgs.typeStr,
  tag: orgs.tag,
  created: orgs.created,
  lastUpdated: orgs.lastUpdated,
  disabledDate: orgs.disabledDate,
};

export type OrgUpdateDto = z.infer<typeof orgUpdateDtoSchema>;
export type OrgCreateDto = z.infer<typeof orgCreateDtoSchema>;
