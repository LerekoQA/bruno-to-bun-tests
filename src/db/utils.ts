import { type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

// This is a bit messy, not sure if there's a better way to get typed columns
export type PgTypedColumn<T> = AnyPgColumn & { _: { data: T } };
export type PgArrayColumn<T> = PgTypedColumn<T[]>;

export function lower(email: PgTypedColumn<string>): SQL<string> {
  return sql<string>`lower(${email})`;
}

export function upper(email: PgTypedColumn<string>): SQL {
  return sql<string>`upper(${email})`;
}

export function trim(email: PgTypedColumn<string>): SQL {
  return sql<string>`trim(${email})`;
}

export function arrayRemoveNulls<T>(arrayColumn: PgArrayColumn<T | null>): SQL<T[]> {
  return sql<T[]>`array_remove(${arrayColumn}, null)`;
}

export function populateDateUpdates(enabled: boolean | undefined) {
  // Set disabledDate to now if disabling, or null if enabling.
  return enabled ? null : enabled === false ? new Date() : undefined;
}
