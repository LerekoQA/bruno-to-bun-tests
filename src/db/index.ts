import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema.ts";

export const db = drizzle(process.env.DA_DB_CONNECTION_STRING, {
  casing: "snake_case",
  logger: true,
  schema: { ...schema },
});

export type DB = typeof db;
