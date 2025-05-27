import { drizzle } from "drizzle-orm/postgres-js";

import * as relations from "./relations";
import * as schema from "./schema";

export const db = drizzle(process.env.DA_DB_CONNECTION_STRING, {
  casing: "snake_case",
  logger: true,
  schema: { ...schema, ...relations },
});

export type DB = typeof db;
