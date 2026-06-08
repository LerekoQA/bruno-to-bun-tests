import { arrayOverlaps, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { ROOT_ORG_ID } from "../guards/shared";
import type { ModelId } from "../models/common/modelId";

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

// Case-insensitive LIKE with backslash as the escape character. Pair with buildLikePattern (or otherwise escape the pattern).
export function ilike(column: SQLWrapper, pattern: string): SQL {
  return sql`${column} ILIKE ${pattern} ESCAPE '\\'`;
}

// Scopes a query to the org subtree rooted at entryOrgId. Returns undefined for ROOT_ORG_ID (no filter — root sees everything).
export function orgTreeScope(orgTreeColumn: PgArrayColumn<number | null>, entryOrgId: ModelId): SQL | undefined {
  if (entryOrgId === ROOT_ORG_ID) {
    return undefined;
  }
  return arrayOverlaps(orgTreeColumn, [entryOrgId]);
}

// Scopes a query to the ancestry of entryOrgId: rows whose org-id column is entryOrgId itself, one of its ancestors, or
// the root org. This is the inverse of orgTreeScope (which scopes to the descendant subtree). An org's org_tree holds the
// org and its ancestors but omits the root org, so root is matched explicitly; the tree is unnested into a scalar set for
// the `= ANY (...)` membership test. Used e.g. for org-level feature-restriction inheritance.
export function orgAncestryScope(orgIdColumn: PgTypedColumn<number | null>, entryOrgId: ModelId): SQL {
  return sql`(${orgIdColumn} = ${ROOT_ORG_ID} OR ${orgIdColumn} = ANY ((SELECT unnest(org.org_tree) FROM org WHERE org.id = ${entryOrgId})))`;
}

export function populateDateUpdates(enabled: boolean | undefined) {
  // Set disabledDate to now if disabling, or null if enabling.
  return enabled ? null : enabled === false ? new Date() : undefined;
}
