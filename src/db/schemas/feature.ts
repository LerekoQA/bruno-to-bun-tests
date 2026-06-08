import { boolean, jsonb, pgTable, serial, text, varchar } from "drizzle-orm/pg-core";

// Catalogue of feature flags. `unrestricted = true` means the feature is on for
// every org; otherwise it is granted per-org/user via `feature_restriction`.
export const feature = pgTable("feature", {
  id: serial().primaryKey(),
  name: varchar().notNull().unique(),
  tags: varchar().array(),
  description: text(),
  unrestricted: boolean().default(false),
  productCode: varchar({ length: 64 }),
  meta: jsonb().default({}),
});
