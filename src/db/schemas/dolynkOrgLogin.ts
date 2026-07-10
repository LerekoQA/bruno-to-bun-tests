import { integer, jsonb, pgTable, serial, text, uniqueIndex } from "drizzle-orm/pg-core";

import { orgs } from "./orgs";

export const dolynkOrgLogin = pgTable(
  "dolynk_org_login",
  {
    id: serial().primaryKey(),
    orgId: integer()
      .notNull()
      .unique("uq_dolynk_org_login_org_id")
      .references(() => orgs.id),
    companyId: text(),
    companyEmail: text().unique("uq_dolynk_org_login_company_email"),
    password: text(),
    username: text(),
    companyName: text(),
    companyAddress: text(),
    countryCode: text(),
    stateCode: text(),
    cityCode: text(),
    languageCode: text(),
    businessCoverageAreas: jsonb(),
  },
  table => [uniqueIndex("ix_dolynk_org_login_company_id").on(table.companyId)],
);
