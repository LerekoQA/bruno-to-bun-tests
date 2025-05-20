import { drizzle } from "drizzle-orm/bun-sql";
import * as schema from "./schema.ts";

export const db = drizzle(process.env.DA_DB_CONNECTION_STRING, {
  casing: "snake_case",
  logger: false,
  schema: { ...schema },
});

export type DB = typeof db;
