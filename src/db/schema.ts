import { pgTable, serial, boolean, varchar, text, jsonb, timestamp } from "drizzle-orm/pg-core";

export const users = pgTable("deepalert_user", {
  id: serial("id").primaryKey(),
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
