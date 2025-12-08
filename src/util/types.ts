// Utility type for adding old fields to a type
// Each field in the original type is duplicated with the suffix "Old"
// This is used for tracking changes in objects
// (JSON patch would be more efficient but this approach is backwards compatible)
export type WithOldFields<T extends Record<string, unknown>> = T & {
  [K in keyof T as `${K & string}Old`]: T[K];
};

/**
 * Compares two objects and returns the changed fields with their old values.
 * For each field in `newValues` that differs from `oldValues`, the result contains:
 * - The new value under the original key
 * - The old value under the key with suffix "Old"
 *
 * @example
 * getRecordDiff({ username: "Alice", enabled: true }, { username: "Bob" })
 * // Returns: { username: "Bob", usernameOld: "Alice" }
 */
export function getRecordDiff<T extends Record<string, unknown>>(oldValues: T, newValues: T) {
  const result: Record<string, unknown> = {};

  for (const key of Object.keys(newValues)) {
    if (newValues[key] !== oldValues[key]) {
      result[key] = newValues[key];
      result[`${key}Old`] = oldValues[key];
    }
  }
  return result as WithOldFields<Partial<T>>;
}
