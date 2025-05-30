import { type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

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

export function populateDateUpdates(enabled: boolean | undefined) {
  // Set disabledDate to now if disabling, or null if enabling.
  return enabled ? null : enabled === false ? new Date() : undefined;
}
