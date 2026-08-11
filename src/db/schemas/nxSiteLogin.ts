import { integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

import { sites } from "./sites";

// `enc:v1:`-encrypted values (nx encryption key); a row is valid with either
// credential shape (viewer username/password or refresh token), refresh token
// preferred.
export const nxSiteLogin = pgTable("nx_site_login", {
  id: serial().primaryKey(),
  siteId: integer()
    .notNull()
    .unique("uq_nx_site_login_site_id")
    .references(() => sites.id),
  username: text(),
  password: text(),
  cloudSystemId: text(),
  refreshToken: text(),
  loginType: text(),
  tokenLastRefreshed: timestamp({ withTimezone: true }),
  created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
});
