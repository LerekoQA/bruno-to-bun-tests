import { uuidv7LowerBound, uuidv7ToMs, uuidv7UpperBound } from "@/util/uuidv7";

// Lower-edge slack: a row's id can precede its logical parent's by generator clock skew, network blips, etc.
export const ID_CLOCK_SKEW_MS = 5 * 60_000;

// Children (alerts/inferences/videos) land throughout a track's life, not at event start
const CHILD_ID_MAX_LAG_MS = 30 * 60_000;

// Chunk-prunable id bounds for child rows of events in [startMs, endMs].
export function childIdWindowBounds(startMs: number, endMs: number): { lower: string; upper: string } {
  return { lower: uuidv7LowerBound(startMs - ID_CLOCK_SKEW_MS), upper: uuidv7UpperBound(endMs + CHILD_ID_MAX_LAG_MS) };
}

// Chunk-prunable id bounds for child rows of events in [minId, maxId].
export function childIdRangeBounds(minId: string, maxId: string): { lower: string; upper: string } {
  return childIdWindowBounds(uuidv7ToMs(minId), uuidv7ToMs(maxId));
}

// Chunk-prunable id bounds for matching a single event's child rows.
export function childIdBounds(eventId: string): { lower: string; upper: string } {
  const ms = uuidv7ToMs(eventId);
  return childIdWindowBounds(ms, ms);
}
