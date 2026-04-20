import { describe, expect, test } from "bun:test";

import { mergeDedupeByCreated } from "../elastic/queries";

type Hit = { trackId: string; created: number };

const mk = (trackId: string, created: number): Hit => ({ trackId, created });

describe("mergeDedupeByCreated", () => {
  test("returns sorted merge of two streams by created desc", () => {
    const alerts = [mk("A", 10), mk("B", 8), mk("C", 6)];
    const inferences = [mk("D", 9), mk("E", 7)];

    const { top, aConsumed, bConsumed } = mergeDedupeByCreated(alerts, inferences, 5);

    expect(top.map(t => t.trackId)).toEqual(["A", "D", "B", "E", "C"]);
    expect(aConsumed).toBe(3);
    expect(bConsumed).toBe(2);
  });

  test("takes top K only and tracks per-stream consumption", () => {
    const alerts = [mk("A", 10), mk("B", 8), mk("C", 6)];
    const inferences = [mk("D", 9), mk("E", 7), mk("F", 5)];

    const { top, aConsumed, bConsumed } = mergeDedupeByCreated(alerts, inferences, 3);

    expect(top.map(t => t.trackId)).toEqual(["A", "D", "B"]);
    expect(aConsumed).toBe(2); // consumed A and B
    expect(bConsumed).toBe(1); // consumed D
  });

  test("dedupes track ids appearing in both streams (first-seen wins)", () => {
    const alerts = [mk("T1", 10), mk("T2", 8)];
    const inferences = [mk("T1", 9), mk("T2", 7)];

    const { top, aConsumed, bConsumed } = mergeDedupeByCreated(alerts, inferences, 5);

    expect(top.map(t => t.trackId)).toEqual(["T1", "T2"]);
    // Both inference entries are walked past (to dedupe), so offsets advance on both sides.
    expect(aConsumed).toBe(2);
    expect(bConsumed).toBe(2);
  });

  test("same-created tiebreaker picks smaller trackId first (matches ES sort)", () => {
    const alerts = [mk("Z", 10)];
    const inferences = [mk("A", 10)];

    const { top } = mergeDedupeByCreated(alerts, inferences, 2);

    expect(top.map(t => t.trackId)).toEqual(["A", "Z"]);
  });

  test("handles one empty stream", () => {
    const alerts = [mk("A", 10), mk("B", 8)];
    const inferences: Hit[] = [];

    const { top, aConsumed, bConsumed } = mergeDedupeByCreated(alerts, inferences, 5);

    expect(top.map(t => t.trackId)).toEqual(["A", "B"]);
    expect(aConsumed).toBe(2);
    expect(bConsumed).toBe(0);
  });

  test("returns empty when both streams empty", () => {
    const { top, aConsumed, bConsumed } = mergeDedupeByCreated([], [], 10);
    expect(top).toEqual([]);
    expect(aConsumed).toBe(0);
    expect(bConsumed).toBe(0);
  });

  test("stops once limit is reached even with plenty remaining", () => {
    const alerts = Array.from({ length: 10 }, (_, i) => mk(`A${i}`, 100 - i));
    const inferences = Array.from({ length: 10 }, (_, i) => mk(`I${i}`, 100 - i - 0.5));

    const { top } = mergeDedupeByCreated(alerts, inferences, 3);

    expect(top.map(t => t.trackId)).toEqual(["A0", "I0", "A1"]);
  });

  test("honours an external seen set across iterations", () => {
    const seen = new Set<string>(["A", "C"]);
    const alerts = [mk("A", 10), mk("B", 8), mk("C", 6), mk("D", 4)];
    const inferences: Hit[] = [];

    const { top, aConsumed } = mergeDedupeByCreated(alerts, inferences, 5, seen);

    expect(top.map(t => t.trackId)).toEqual(["B", "D"]);
    expect(aConsumed).toBe(4); // all 4 consumed, even the skipped A and C
    expect([...seen].sort()).toEqual(["A", "B", "C", "D"]); // set now has the newly-added tracks
  });

  test("pathological: single track dominating a batch advances the cursor past every dup", () => {
    // Simulates a sensor flagging the same track over and over; within-batch dedup
    // collapses to one unique track, but consumed == batch size so the caller can
    // re-fetch and continue on the next iteration.
    const alerts = Array.from({ length: 21 }, (_, i) => mk("T1", 100 - i));
    const inferences: Hit[] = [];

    const { top, aConsumed } = mergeDedupeByCreated(alerts, inferences, 20);

    expect(top.map(t => t.trackId)).toEqual(["T1"]);
    expect(aConsumed).toBe(21);
  });
});
