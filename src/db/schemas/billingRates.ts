import { integer, jsonb, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";

export const billingRates = pgTable("billing_rate", {
  id: serial().primaryKey(),
  rateInfo: jsonb(),
  tierId: integer(),
  dataOriginId: integer(), // TODO, foreign key
  product: text().unique(),
  meta: jsonb(),
  created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
  productCode: varchar({ length: 64 }),
});
