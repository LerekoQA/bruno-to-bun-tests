import { randomUUIDv7 } from "bun";

const UUIDV7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// True if `s` is a canonical UUIDv7 string (version nibble = 7, variant = 10xx).
export function isUuidV7(s: string): boolean {
  return UUIDV7_REGEX.test(s);
}

// Inclusive lower-bound UUIDv7 for a given timestamp. Used as a literal
// chunk-pruning bound so the planner can exclude chunks at plan time.
// Clamped to epoch — callers pass startTime - leeway, which can go negative, and randomUUIDv7 throws on negative ms.
export function uuidv7LowerBound(date: Date | number): string {
  const ms = Math.max(0, typeof date === "number" ? date : date.getTime());
  return `${randomUUIDv7("hex", ms).slice(0, 14)}7000-8000-000000000000`;
}

// Inclusive upper-bound UUIDv7 for a given timestamp.
export function uuidv7UpperBound(date: Date | number): string {
  const ms = Math.max(0, typeof date === "number" ? date : date.getTime());
  return `${randomUUIDv7("hex", ms).slice(0, 14)}7fff-bfff-ffffffffffff`;
}

// Unix-ms timestamp encoded in the first 48 bits of a UUIDv7.
export function uuidv7ToMs(id: string): number {
  const hex = id.replace(/-/g, "");
  if (hex.length !== 32) {
    throw new Error(`Invalid UUID string: ${id}`);
  }
  return Number.parseInt(hex.slice(0, 12), 16);
}
