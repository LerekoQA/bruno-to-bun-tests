import { type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/bun-sql";

export function lower(email: AnyPgColumn): SQL {
  return sql`lower
      (${email})`;
}

export function upper(email: AnyPgColumn): SQL {
  return sql`upper
      (${email})`;
}

export function trim(email: AnyPgColumn): SQL {
  return sql`trim
      (${email})`;
}
