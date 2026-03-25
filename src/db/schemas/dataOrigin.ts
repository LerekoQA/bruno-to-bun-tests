import { jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const dataOrigin = pgTable("data_origin", {
  id: serial().primaryKey(),
  name: text().notNull().unique(),
  description: text(),
  defaultConfig: jsonb(),
  meta: jsonb(),
  created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
});
