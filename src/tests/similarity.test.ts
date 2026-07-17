import { describe, expect, test } from "bun:test";

import { similarity } from "../util/similarity";

describe("similarity", () => {
  test("identical strings return 1", () => {
    expect(similarity("hello", "hello")).toBe(1);
  });

  test("completely different strings return 0 or near 0", () => {
    expect(similarity("abc", "xyz")).toBeLessThan(0.5);
  });

  test("empty strings return 1", () => {
    expect(similarity("", "")).toBe(1);
  });

  test("one empty string returns 0", () => {
    expect(similarity("hello", "")).toBe(0);
  });

  test("case insensitive", () => {
    expect(similarity("Hello", "hello")).toBe(1);
  });

  test("partial match returns intermediate value", () => {
    const score = similarity("jas", "jasmin");
    expect(score).toBeGreaterThan(0.4);
    expect(score).toBeLessThan(1);
  });

  test("longer partial match scores higher than shorter", () => {
    const shortMatch = similarity("jas", "jason corporation international");
    const longMatch = similarity("jas", "jason");
    expect(longMatch).toBeGreaterThan(shortMatch);
  });
});
