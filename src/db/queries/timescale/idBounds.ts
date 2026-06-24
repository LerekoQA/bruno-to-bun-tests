import { uuidv7LowerBound, uuidv7ToMs, uuidv7UpperBound } from "../../../util/uuidv7";

// Alerts/inferences/videos are written shortly after their event; this leeway widens the id-range
// chunk bound on the child hypertables so a child written into the adjacent chunk is still matched.
export const CHILD_ID_LEEWAY_MS = 60_000;

// Flags/reviews are written on a manual action that can land minutes after the event/alert, so their
// hypertables are bounded only on the lower edge. This margin absorbs that lag and clock skew.
export const SECONDARY_ID_SKEW_MS = 5 * 60_000;

// Symmetric id-range bounds around a single event id, widened by CHILD_ID_LEEWAY_MS, for matching
// child rows (alerts/inferences/videos) while still letting TimescaleDB prune chunks.
export function childIdBounds(eventId: string): { lower: string; upper: string } {
  const ms = uuidv7ToMs(eventId);
  return { lower: uuidv7LowerBound(ms - CHILD_ID_LEEWAY_MS), upper: uuidv7UpperBound(ms + CHILD_ID_LEEWAY_MS) };
}
