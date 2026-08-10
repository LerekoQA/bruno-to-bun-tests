import { z } from "@hono/zod-openapi";
import { relations, sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

import { boundedString } from "@/models/common/string";
import { type Schedule, scheduleSchema } from "@/models/schedule";

import { sites } from "./sites";

export enum AccountKeyholderPermission {
  CancelArms = "cancel_arms",
  ChangeSchedules = "change_schedules",
  AcceptAlarmClosure = "accept_alarm_closure",
}

export const accountKeyholderPermissionSchema = z.enum(AccountKeyholderPermission);

export enum AccountKeyholderSecretField {
  Passcode = "passcode",
  DuressPasscode = "duressPasscode",
}
export const accountKeyholderSecretFieldSchema = z.enum(AccountKeyholderSecretField);

// null = always available
export const availabilityScheduleSchema = z.array(scheduleSchema).nonempty().nullable();

export const accountKeyholders = pgTable(
  "account_keyholder",
  {
    id: serial().primaryKey(),
    siteId: integer()
      .notNull()
      .references(() => sites.id),
    name: text().notNull(),
    phone: text().notNull(),
    email: text(),
    address: text(),
    notes: text(),
    priority: integer().notNull(),
    availabilitySchedule: jsonb().$type<Schedule[]>(),
    permissions: text().array().$type<AccountKeyholderPermission[]>(),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
    passcode: text(), // AES-256-GCM encrypted
    duressPasscode: text(), // AES-256-GCM encrypted
  },
  table => [index("idx_account_keyholder_site_id").on(table.siteId)],
);

export const accountKeyholdersRelations = relations(accountKeyholders, ({ one }) => ({
  site: one(sites, { fields: [accountKeyholders.siteId], references: [sites.id] }),
}));

export const accountKeyholderCreateDtoSchema = z.object({
  name: boundedString(256),
  phone: z.e164("Invalid phone number. Please enter the phone number with the country code at the beginning, e.g. +27821234567"),
  email: z.email().nullish(),
  address: boundedString(500).nullish(),
  notes: boundedString(500).nullish(),
  availabilitySchedule: availabilityScheduleSchema.nullish(),
  permissions: z.array(accountKeyholderPermissionSchema).default([]),
  passcode: boundedString(64).nullish(),
  duressPasscode: boundedString(64).nullish(),
});

export const accountKeyholderUpdateDtoSchema = accountKeyholderCreateDtoSchema.partial().extend({
  priority: z.number().int().positive().optional(),
  permissions: z.array(accountKeyholderPermissionSchema).optional(),
});

export const accountKeyholderReorderDtoSchema = z.object({
  sourceId: z.number().int().positive(),
  targetId: z.number().int().positive(),
});

export const accountKeyholderReturnColumns = {
  id: accountKeyholders.id,
  siteId: accountKeyholders.siteId,
  name: accountKeyholders.name,
  phone: accountKeyholders.phone,
  email: accountKeyholders.email,
  address: accountKeyholders.address,
  notes: accountKeyholders.notes,
  priority: accountKeyholders.priority,
  availabilitySchedule: accountKeyholders.availabilitySchedule,
  permissions: accountKeyholders.permissions,
  passcodeSet: sql<boolean>`${accountKeyholders.passcode} is not null`,
  duressPasscodeSet: sql<boolean>`${accountKeyholders.duressPasscode} is not null`,
  created: accountKeyholders.created,
  lastUpdated: accountKeyholders.lastUpdated,
};

export type AccountKeyholderCreateDto = z.infer<typeof accountKeyholderCreateDtoSchema>;
export type AccountKeyholderUpdateDto = z.infer<typeof accountKeyholderUpdateDtoSchema>;
export type AccountKeyholderReorderDto = z.infer<typeof accountKeyholderReorderDtoSchema>;
