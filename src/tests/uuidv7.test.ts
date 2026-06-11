import { describe, expect, test } from "bun:test";

import { uuidv7LowerBound, uuidv7ToMs, uuidv7UpperBound } from "../util/uuidv7";

describe("uuidv7 bounds", () => {
  test("encode the timestamp in the first 48 bits", () => {
    const ms = 1_700_000_000_000;
    expect(uuidv7ToMs(uuidv7LowerBound(ms))).toBe(ms);
    expect(uuidv7ToMs(uuidv7UpperBound(ms))).toBe(ms);
  });

  // Callers pass `startTime - LEEWAY`, which goes negative for tiny/zero startTimes
  // (reachable via `?startTime=` → 0). randomUUIDv7 throws on a negative ms, so the
  // bounds must clamp to the epoch instead of crashing the whole query.
  test("clamp sub-epoch inputs to the epoch bound instead of throwing", () => {
    expect(uuidv7LowerBound(-60_000)).toBe("00000000-0000-7000-8000-000000000000");
    expect(uuidv7UpperBound(-60_000)).toBe("00000000-0000-7fff-bfff-ffffffffffff");
    expect(uuidv7LowerBound(0)).toBe("00000000-0000-7000-8000-000000000000");
  });
});
