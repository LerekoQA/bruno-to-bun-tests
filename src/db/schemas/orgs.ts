import { relations, sql } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, serial, smallint, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { createSchemaFactory } from "drizzle-zod";
import { z } from "@hono/zod-openapi";

import { arrayRemoveNulls } from "../utils";
import { sites } from "./sites";
import { userOrgRoles } from "./userOrgRoles";

export const orgs = pgTable(
  "org",
  {
    id: serial().primaryKey(),
    enabled: boolean().notNull().default(true),
    orgLevel: smallint().notNull(),
    orgTree: integer().array().$type<(number | null)[]>().notNull().unique(),
    name: varchar({ length: 512 }).notNull(),
    typeStr: varchar({ length: 50 }).notNull(),
    tag: text(),
    meta: jsonb(),
    logo: jsonb(),
    defaultAlertConfigs: jsonb(),
    disabledDate: timestamp({ withTimezone: true }),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
  },
  table => {
    return {
      orgTreeUnique: uniqueIndex("orgTree_unique").on(table.orgTree),
      tagUniqueNonNull: uniqueIndex("idx_unique_org_tag_non_null").on(table.tag).where(sql`${table.tag} IS NOT NULL`),
    };
  },
);

export const orgsRelations = relations(orgs, ({ many }) => ({
  userOrgRoles: many(userOrgRoles),
  sites: many(sites),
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
