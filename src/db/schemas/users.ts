import { z } from "@hono/zod-openapi";
import { relations } from "drizzle-orm";
import { boolean, jsonb, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { createSchemaFactory } from "drizzle-zod";
import { ModelIdSchema } from "../../models/common/modelId";
import { userOrgRoles } from "./userOrgRoles";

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
  lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
  disabledDate: timestamp({ withTimezone: true }),
  totpSecret: varchar({ length: 32 }),
  totpVerified: boolean().notNull().default(false),
  jobDescription: text(),
});

const userMetaSchema = z.object({
  alert_gui_settings: z
    .object({
      theme: z.enum(["light", "dark"]),
      strategy: z.enum(["newer", "older"]),
    })
    .optional(),
  org_id: ModelIdSchema.optional(),
});

const userSchemaRefinement = { email: z.email(), meta: userMetaSchema };

export const usersRelations = relations(users, ({ many }) => ({
  userOrgRoles: many(userOrgRoles),
}));

const { createInsertSchema, createUpdateSchema } = createSchemaFactory({
  zodInstance: z,
  coerce: { date: true },
});

// Not all fields can be set on create or update
export const userUpdateDtoSchema = createUpdateSchema(users, userSchemaRefinement)
  .pick({
    enabled: true,
    username: true,
    email: true,
    firstName: true,
    lastName: true,
    contactNumber: true,
    jobDescription: true,
  })
  .partial({ username: true });

export const userCreateDtoSchema = createInsertSchema(users, userSchemaRefinement).pick({
  username: true,
  email: true,
  password: true,
  firstName: true,
  lastName: true,
  contactNumber: true,
  jobDescription: true,
  meta: true,
});

export const defaultReturningUserColumns = {
  id: users.id,
  enabled: users.enabled,
  username: users.username,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  contactNumber: users.contactNumber,
  jobDescription: users.jobDescription,
  created: users.created,
  lastUpdated: users.lastUpdated,
  disabledDate: users.disabledDate,
};

export type UserUpdateDto = z.infer<typeof userUpdateDtoSchema>;
export type UserCreateDto = z.infer<typeof userCreateDtoSchema>;
