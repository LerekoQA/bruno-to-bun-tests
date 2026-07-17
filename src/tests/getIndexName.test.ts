import { describe, expect, test } from "bun:test";

import { getIndexName } from "../elastic/util";

describe("getIndexName", () => {
  test("returns alias with YYYY-M suffix", () => {
    const date = new Date("2024-06-15T12:00:00Z");
    expect(getIndexName("alerts", date)).toBe("alerts_2024-6");
  });

  test("does not pad single-digit months", () => {
    const date = new Date("2024-01-05T12:00:00Z");
    expect(getIndexName("inferences_staging", date)).toBe("inferences_staging_2024-1");
  });

  test("handles end of year", () => {
    const date = new Date("2024-12-31T23:59:59Z");
    expect(getIndexName("events", date)).toBe("events_2024-12");
  });

  test("defaults to current date when undefined", () => {
    const now = new Date();
    const result = getIndexName("alerts", undefined);
    const expected = `alerts_${now.getFullYear()}-${now.getMonth() + 1}`;
    expect(result).toBe(expected);
  });

  test("handles undefined alias gracefully", () => {
    const now = new Date();
    // @ts-expect-error
    const result = getIndexName(undefined, undefined);
    const expected = `undefined_${now.getFullYear()}-${now.getMonth() + 1}`;
    expect(result).toBe(expected);
  });
});
