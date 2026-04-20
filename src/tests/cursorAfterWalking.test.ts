import { describe, expect, test } from "bun:test";

import { cursorAfterWalking, type FlaggedItem } from "../elastic/queries";

const a = (created: number, trackId: string): FlaggedItem => ({ created, trackId, source: "alerts" });
const i = (created: number, trackId: string): FlaggedItem => ({ created, trackId, source: "inferences" });

describe("cursorAfterWalking", () => {
  test("returns empty cursor when prior undefined and nothing walked", () => {
    expect(cursorAfterWalking(undefined, [])).toEqual({});
  });

  test("preserves prior cursor when nothing walked", () => {
    const prior = { alerts: { created: 100, trackId: "A" }, inferences: { created: 90, trackId: "I" } };
    expect(cursorAfterWalking(prior, [])).toEqual(prior);
  });

  test("advances only alerts cursor when only alerts items walked", () => {
    const prior = { inferences: { created: 90, trackId: "I" } };
    const walked = [a(100, "A1"), a(95, "A2")];

    const result = cursorAfterWalking(prior, walked);

    expect(result).toEqual({
      alerts: { created: 95, trackId: "A2" },
      inferences: { created: 90, trackId: "I" },
    });
  });

  test("advances each stream to its last walked item when interleaved", () => {
    const walked = [a(100, "A1"), i(99, "I1"), a(97, "A2"), i(95, "I2"), a(93, "A3")];

    const result = cursorAfterWalking(undefined, walked);

    expect(result).toEqual({
      alerts: { created: 93, trackId: "A3" },
      inferences: { created: 95, trackId: "I2" },
    });
  });

  test("leaves inferences cursor on prior when all walked items are alerts", () => {
    const prior = { inferences: { created: 200, trackId: "PRIOR_I" } };
    const walked = [a(100, "A1")];

    const result = cursorAfterWalking(prior, walked);

    expect(result).toEqual({
      alerts: { created: 100, trackId: "A1" },
      inferences: { created: 200, trackId: "PRIOR_I" },
    });
  });

  test("omits streams with no cursor (neither prior nor walked)", () => {
    const walked = [a(100, "A1")];
    const result = cursorAfterWalking(undefined, walked);

    expect(result).toEqual({ alerts: { created: 100, trackId: "A1" } });
    expect("inferences" in result).toBe(false);
  });
});
