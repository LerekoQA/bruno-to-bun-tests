import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  casing: "snake_case",
  dbCredentials: {
    url: process.env.DA_DB_CONNECTION_STRING,
  },
  schema: "./src/db/schemas",
  out: "./drizzle",
  tablesFilter: [
    "ajax",
    "alert_end_point",
    "alert_web_user_org",
    "alert_web_user_role",
    "billing_rate",
    "data_origin",
    "deepalert_user",
    "dolynk_org_login",
    "dyndns_configuration",
    "hub",
    "org",
    "provisioning_events",
    "role",
    "sensor",
    "site",
    "site_note",
    "telegram_bot",
    "usage_snapshots",
    "user_org_role",
    "wireguard",
  ],
});
