import { relations, sql } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, serial, smallint, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { userOrgRoles } from "./userOrgRoles";

export const orgs = pgTable(
  "org",
  {
    id: serial().primaryKey(),
    enabled: boolean().notNull().default(true),
    orgLevel: smallint().notNull(),
    orgTree: integer().array().notNull().unique(),
    name: varchar({ length: 512 }).notNull(),
    typeStr: varchar({ length: 50 }).notNull(),
    tag: text(),
    meta: jsonb(),
    logo: jsonb(),
    defaultAlertRules: jsonb(),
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
}));
