import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { toSafeArray, zQueryArray, zQueryBool, zQueryId } from "../util/zodHelpers";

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

  describe("zQueryArray", () => {
    describe("with z.coerce.number()", () => {
      const schema = zQueryArray(z.coerce.number());

      test("should parse comma-separated string into array of numbers", () => {
        expect(schema.parse("1,2,3")).toEqual([1, 2, 3]);
      });

      test("should handle single value", () => {
        expect(schema.parse("42")).toEqual([42]);
      });

      test("should trim whitespace around values", () => {
        expect(schema.parse("1, 2, 3")).toEqual([1, 2, 3]);
        expect(schema.parse(" 1 , 2 , 3 ")).toEqual([1, 2, 3]);
      });

      test("should strip surrounding [] from string", () => {
        expect(schema.parse("[1,2,3]")).toEqual([1, 2, 3]);
        expect(schema.parse("[1,2,3")).toEqual([1, 2, 3]);
        expect(schema.parse("1,2,3]")).toEqual([1, 2, 3]);
      });

      test("should fail for empty string (min length 1)", () => {
        expect(() => schema.parse("")).toThrow();
      });

      test("should fail for just [] (min length 1)", () => {
        expect(() => schema.parse("[]")).toThrow();
        expect(() => schema.parse("[")).toThrow();
        expect(() => schema.parse("]")).toThrow();
      });

      test("should fail for undefined or null (min length 1)", () => {
        expect(() => schema.parse(undefined)).toThrow();
        expect(() => schema.parse(null)).toThrow();
      });

      test("should allow empty array with minLength 0", () => {
        const optionalSchema = zQueryArray(z.coerce.number(), 0);
        expect(optionalSchema.parse("")).toEqual([]);
        expect(optionalSchema.parse("[]")).toEqual([]);
        expect(optionalSchema.parse(undefined)).toEqual([]);
        expect(optionalSchema.parse(null)).toEqual([]);
      });

      test("should pass through arrays unchanged", () => {
        expect(schema.parse([1, 2, 3])).toEqual([1, 2, 3]);
        expect(schema.parse(["1", "2", "3"])).toEqual([1, 2, 3]);
      });

      test("should wrap non-string, non-array values in array", () => {
        expect(schema.parse(42)).toEqual([42]);
      });
    });

    describe("with z.string()", () => {
      const schema = zQueryArray(z.string());

      test("should parse comma-separated string into array of strings", () => {
        expect(schema.parse("a,b,c")).toEqual(["a", "b", "c"]);
      });

      test("should trim whitespace around values", () => {
        expect(schema.parse("a, b, c")).toEqual(["a", "b", "c"]);
      });

      test("should strip surrounding []", () => {
        expect(schema.parse("[a,b,c]")).toEqual(["a", "b", "c"]);
      });
    });

    describe("with zQueryId", () => {
      const schema = zQueryArray(zQueryId);

      test("should parse comma-separated IDs", () => {
        expect(schema.parse("1,2,3")).toEqual([1, 2, 3]);
      });

      test("should fail for invalid IDs", () => {
        expect(() => schema.parse("0,1,2")).toThrow();
        expect(() => schema.parse("-1,2,3")).toThrow();
        expect(() => schema.parse("abc")).toThrow();
      });
    });
  });
});
