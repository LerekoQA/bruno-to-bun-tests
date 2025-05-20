import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  casing: "snake_case",
  dbCredentials: {
    url: process.env.DA_DB_CONNECTION_STRING,
  },
  schema: "./src/db/schema.ts",
});
