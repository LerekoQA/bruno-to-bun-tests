import { describe, expect, test } from "bun:test";
import { toSafeArray, zQueryBool, zQueryId } from "../util/zodHelpers";

describe("zodHelpers utility", () => {
  describe("zQueryBool", () => {
    test("should convert truthy string values to true", () => {
      const truthyValues = ["1", "true", "on", "yes", "y", ""];

      for (const value of truthyValues) {
        const result = zQueryBool.parse(value);
        expect(result).toBe(true);
      }
    });

    test("should convert falsy string values to false", () => {
      const falsyValues = ["0", "false", "off", "no", "n"];

      for (const value of falsyValues) {
        const result = zQueryBool.parse(value);
        expect(result).toBe(false);
      }
    });

    test("should convert truthy string values to true (case insensitive)", () => {
      const truthyValues = ["TRUE", "True", "ON", "YES", "Y"];

      for (const value of truthyValues) {
        const result = zQueryBool.parse(value);
        expect(result).toBe(true);
      }
    });

    test("should convert falsy string values to false (case insensitive)", () => {
      const falsyValues = ["FALSE", "False", "OFF", "NO", "N"];

      for (const value of falsyValues) {
        const result = zQueryBool.parse(value);
        expect(result).toBe(false);
      }
    });

    test("should pass through non-string values unchanged", () => {
      expect(zQueryBool.parse(true)).toBe(true);
      expect(zQueryBool.parse(false)).toBe(false);
    });

    test("should fail validation for unrecognized string values", () => {
      expect(() => zQueryBool.parse("invalid")).toThrow();
      expect(() => zQueryBool.parse("maybe")).toThrow();
    });
  });

  describe("zQueryId", () => {
    test("should convert valid string numbers to positive integers", () => {
      expect(zQueryId.parse("1")).toBe(1);
      expect(zQueryId.parse("123")).toBe(123);
      expect(zQueryId.parse("999")).toBe(999);
    });

    test("should pass through non-string values", () => {
      expect(zQueryId.parse(42)).toBe(42);
    });

    test("should fail validation for invalid string numbers", () => {
      expect(() => zQueryId.parse("0")).toThrow(); // ModelId must be positive
      expect(() => zQueryId.parse("-1")).toThrow(); // ModelId must be positive
      expect(() => zQueryId.parse("abc")).toThrow(); // Not a number
      expect(() => zQueryId.parse("")).toThrow(); // Empty string
    });

    test("should fail validation for non-positive numbers", () => {
      expect(() => zQueryId.parse(0)).toThrow();
      expect(() => zQueryId.parse(-5)).toThrow();
    });
  });

  describe("toSafeArray", () => {
    test("should return arrays unchanged", () => {
      const arr = [1, 2, 3];
      expect(toSafeArray(arr)).toBe(arr);
      expect(toSafeArray([])).toEqual([]);
    });

    test("should wrap non-array values in an array", () => {
      expect(toSafeArray("hello")).toEqual(["hello"]);
      expect(toSafeArray(42)).toEqual([42]);
      expect(toSafeArray(true)).toEqual([true]);
      expect(toSafeArray(null)).toEqual([null]);
      expect(toSafeArray(undefined)).toEqual([undefined]);
    });

    test("should handle objects", () => {
      const obj = { key: "value" };
      expect(toSafeArray(obj)).toEqual([obj]);
    });
  });
});
