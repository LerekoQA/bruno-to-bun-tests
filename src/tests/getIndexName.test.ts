import { describe, expect, test } from "bun:test";
import { getIndexName } from "../elastic/util";

describe("getIndexName", () => {
  test("returns alias with YYYY-MM suffix", () => {
    const date = new Date("2024-06-15T12:00:00Z");
    expect(getIndexName("alerts", date)).toBe("alerts_2024-06");
  });

  test("pads single-digit months with leading zero", () => {
    const date = new Date("2024-01-05T12:00:00Z");
    expect(getIndexName("inferences_staging", date)).toBe("inferences_staging_2024-01");
  });

  test("handles end of year", () => {
    const date = new Date("2024-12-31T23:59:59Z");
    expect(getIndexName("events", date)).toBe("events_2024-12");
  });

  test("defaults to current date when undefined", () => {
    const result = getIndexName("alerts", undefined);
    const expected = `alerts_${new Date().toISOString().slice(0, 7)}`;
    expect(result).toBe(expected);
  });

  test("handles undefined alias gracefully", () => {
    // @ts-expect-error
    const result = getIndexName(undefined, undefined);
    const expected = `undefined_${new Date().toISOString().slice(0, 7)}`;
    expect(result).toBe(expected);
  });
});
