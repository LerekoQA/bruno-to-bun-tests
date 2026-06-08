import { integer, pgTable, serial } from "drizzle-orm/pg-core";

// Grants a feature to an org (and its descendants, via the org tree) and/or to
// a single user. At least one of `orgId` / `userId` is set — the DB only forbids
// both being null, so a row MAY set both for a user-scoped grant within an org.
// Org-level checks therefore consider only rows where `userId IS NULL`, to avoid
// treating a per-user grant as enabled for the whole org.
export const featureRestriction = pgTable("feature_restriction", {
  id: serial().primaryKey(),
  featureId: integer().notNull(),
  orgId: integer(),
  userId: integer(),
});
