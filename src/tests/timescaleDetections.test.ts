import { describe, expect, test } from "bun:test";

import { normalizeDetections } from "../util/timescaleDetections";

describe("normalizeDetections", () => {
  test("converts positional arrays to detection objects", () => {
    expect(normalizeDetections([["vehicles", 0.29, 81, 157, 99, 181]])).toEqual([
      { inferenceClass: "vehicles", inferenceProbability: 0.29, x0: 81, y0: 157, x1: 99, y1: 181 },
    ]);
  });

  test("passes through already-object detections", () => {
    const obj = { inferenceClass: "person", inferenceProbability: 0.9, x0: 1, y0: 2, x1: 3, y1: 4 };
    expect(normalizeDetections([obj])).toEqual([obj]);
  });

  test("returns [] for null/empty/malformed input", () => {
    expect(normalizeDetections(null)).toEqual([]);
    expect(normalizeDetections([])).toEqual([]);
    expect(normalizeDetections([["too", "short"]])).toEqual([]);
  });
});
