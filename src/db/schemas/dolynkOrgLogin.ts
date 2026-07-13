import { integer, jsonb, pgTable, serial, text, unique, uniqueIndex } from "drizzle-orm/pg-core";

import { orgs } from "./orgs";

export const dolynkOrgLogin = pgTable(
  "dolynk_org_login",
  {
    id: serial().primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .unique("uq_dolynk_org_login_org_id")
      .references(() => orgs.id),
    companyId: text("company_id"),
    companyEmail: text("company_email"),
    password: text("password"),
    username: text("username"),
    companyName: text("company_name"),
    companyAddress: text("company_address"),
    countryCode: text("country_code"),
    stateCode: text("state_code"),
    cityCode: text("city_code"),
    languageCode: text("language_code"),
    businessCoverageAreas: jsonb("business_coverage_areas"),
  },
  table => [
    uniqueIndex("ix_dolynk_org_login_company_id").on(table.companyId),
    unique("uq_dolynk_org_login_company_email").on(table.companyEmail),
  ],
);
