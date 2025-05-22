import { sql } from "drizzle-orm";
import { relations } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, serial, smallint, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";

export const users = pgTable("deepalert_user", {
  id: serial().primaryKey(),
  enabled: boolean().notNull().default(false),
  username: varchar({ length: 120 }).notNull().unique(),
  email: varchar({ length: 120 }).notNull(),
  password: varchar({ length: 128 }).notNull(),
  firstName: varchar({ length: 120 }).notNull(),
  lastName: varchar({ length: 120 }).notNull(),
  contactNumber: varchar({ length: 20 }),
  meta: jsonb(),
  created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastUpdated: timestamp({ withTimezone: true }),
  disabledDate: timestamp({ withTimezone: true }),
  totpSecret: varchar({ length: 32 }),
  totpVerified: boolean().notNull().default(false),
  jobDescription: text(),
});

export const orgs = pgTable(
  "org",
  {
    id: integer().primaryKey(),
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

export const roles = pgTable("role", {
  id: integer().primaryKey(),
  role: text().notNull().unique(),
  description: text(),
  // Ignore the foreign key constraint for now
  endPointType: varchar({ length: 128 }),
  meta: jsonb(),
  created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
});

export const userOrgRoles = pgTable(
  "user_org_role",
  {
    id: integer().primaryKey(),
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
