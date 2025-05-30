import { relations } from "drizzle-orm";
import { integer, jsonb, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { userOrgRoles } from "./userOrgRoles";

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

export const rolesRelations = relations(roles, ({ many }) => ({
  userOrgRoles: many(userOrgRoles),
}));
