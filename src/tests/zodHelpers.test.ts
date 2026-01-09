import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  buildQueryCursor,
  normalizeArrayQueryParams,
  toSafeArray,
  zQueryArray,
  zQueryBool,
  zQueryCursor,
  zQueryId,
} from "../util/zodHelpers";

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

  describe("zQueryValidator / normalizeArrayQueryParams", () => {
    describe("handling multiple arrays in the same query", () => {
      const schema = z.object({
        siteIds: zQueryArray(zQueryId),
        orgIds: zQueryArray(zQueryId),
        tags: zQueryArray(z.string()),
      });

      test("should handle multiple array-style params", () => {
        const mockQuery = {
          "siteIds[]": ["1", "2", "3"],
          "orgIds[]": ["10", "20"],
          "tags[]": ["critical", "warning"],
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          siteIds: [1, 2, 3],
          orgIds: [10, 20],
          tags: ["critical", "warning"],
        });
      });

      test("should handle multiple comma-separated params", () => {
        const mockQuery = {
          siteIds: "1,2,3",
          orgIds: "10,20",
          tags: "critical,warning",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          siteIds: [1, 2, 3],
          orgIds: [10, 20],
          tags: ["critical", "warning"],
        });
      });

      test("should handle mixed array-style and comma-separated params", () => {
        const mockQuery = {
          "siteIds[]": ["1", "2"],
          orgIds: "10,20,30",
          "tags[]": "critical",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          siteIds: [1, 2],
          orgIds: [10, 20, 30],
          tags: ["critical"],
        });
      });
    });

    describe("mixture of array-style params and comma-separated values", () => {
      const schema = z.object({
        ids: zQueryArray(zQueryId),
        status: z.string().optional(),
      });

      test("should normalize array-style params with single value", () => {
        const mockQuery = {
          "ids[]": "1",
          status: "active",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          ids: [1],
          status: "active",
        });
      });

      test("should normalize array-style params with multiple values", () => {
        const mockQuery = {
          "ids[]": ["1", "2", "3"],
          status: "active",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          ids: [1, 2, 3],
          status: "active",
        });
      });

      test("should merge multiple array-style params with same key", () => {
        const mockQuery = {
          "ids[]": ["1", "2"],
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          ids: [1, 2],
        });
      });

      test("should handle both array-style and non-array params with merging", () => {
        const mockQuery = {
          ids: "5",
          "ids[]": ["7", "8"],
          status: "pending",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          ids: [5, 7, 8],
          status: "pending",
        });
      });
    });

    describe("invalid data", () => {
      const schema = z.object({
        siteIds: zQueryArray(zQueryId),
        count: zQueryId.optional(),
        enabled: zQueryBool.optional(),
      });

      test("should fail for invalid IDs in array", () => {
        const mockQuery = {
          "siteIds[]": ["1", "0", "3"],
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        expect(() => normalizedSchema.parse(mockQuery)).toThrow();
      });

      test("should fail for negative IDs in array", () => {
        const mockQuery = {
          siteIds: "1,-5,3",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        expect(() => normalizedSchema.parse(mockQuery)).toThrow();
      });

      test("should fail for non-numeric IDs in array", () => {
        const mockQuery = {
          "siteIds[]": ["1", "abc", "3"],
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        expect(() => normalizedSchema.parse(mockQuery)).toThrow();
      });

      test("should fail for invalid single ID", () => {
        const mockQuery = {
          siteIds: "1,2,3",
          count: "0",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        expect(() => normalizedSchema.parse(mockQuery)).toThrow();
      });

      test("should fail for invalid boolean value", () => {
        const mockQuery = {
          siteIds: "1,2,3",
          enabled: "invalid",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        expect(() => normalizedSchema.parse(mockQuery)).toThrow();
      });

      test("should fail for missing required array param", () => {
        const mockQuery = {
          count: "5",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        expect(() => normalizedSchema.parse(mockQuery)).toThrow();
      });

      test("should fail for empty array when minLength is 1", () => {
        const mockQuery = {
          siteIds: "",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        expect(() => normalizedSchema.parse(mockQuery)).toThrow();
      });
    });

    describe("edge cases", () => {
      const schema = z.object({
        ids: zQueryArray(zQueryId, 0),
        names: zQueryArray(z.string(), 0),
      });

      test("should handle empty arrays with minLength 0", () => {
        const mockQuery = {
          ids: "",
          names: "[]",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          ids: [],
          names: [],
        });
      });

      test("should handle whitespace in array values", () => {
        const mockQuery = {
          ids: " 1 , 2 , 3 ",
          names: " alice , bob , charlie ",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          ids: [1, 2, 3],
          names: ["alice", "bob", "charlie"],
        });
      });

      test("should handle square brackets in values", () => {
        const mockQuery = {
          ids: "[1,2,3]",
          names: "[alice,bob]",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          ids: [1, 2, 3],
          names: ["alice", "bob"],
        });
      });

      test("should handle single values without commas", () => {
        const mockQuery = {
          ids: "42",
          names: "alice",
        };

        const normalizedSchema = normalizeArrayQueryParams(schema);
        const result = normalizedSchema.parse(mockQuery);

        expect(result).toEqual({
          ids: [42],
          names: ["alice"],
        });
      });
    });
  });

  describe("zQueryCursor", () => {
    const cursorSchema = z.object({
      created: z.number(),
      trackId: z.string(),
    });

    test("should decode valid base64url encoded cursor", () => {
      const cursorObj = { created: 1234567890, trackId: "abc123" };
      const encoded = buildQueryCursor(cursorObj);

      const schema = zQueryCursor(cursorSchema);
      const result = schema.parse(encoded);

      expect(result).toEqual(cursorObj);
    });

    test("should return undefined for empty string", () => {
      const schema = zQueryCursor(cursorSchema);
      const result = schema.parse("");

      expect(result).toBeUndefined();
    });

    test("should return undefined for undefined input", () => {
      const schema = zQueryCursor(cursorSchema);
      const result = schema.parse(undefined);

      expect(result).toBeUndefined();
    });

    test("should return undefined for invalid base64url", () => {
      const schema = zQueryCursor(cursorSchema);
      const result = schema.parse("not-valid-base64!!!");

      expect(result).toBeUndefined();
    });

    test("should return undefined for invalid JSON", () => {
      const schema = zQueryCursor(cursorSchema);
      const invalidJson = Buffer.from("{invalid json}").toString("base64url");
      const result = schema.parse(invalidJson);

      expect(result).toBeUndefined();
    });

    test("should return undefined for cursor that fails schema validation", () => {
      const schema = zQueryCursor(cursorSchema);
      const invalidCursor = { created: "not-a-number", trackId: "abc123" };
      const encoded = Buffer.from(JSON.stringify(invalidCursor)).toString("base64url");
      const result = schema.parse(encoded);

      expect(result).toBeUndefined();
    });

    test("should handle cursor with additional properties", () => {
      const schema = zQueryCursor(cursorSchema);
      const cursorObj = { created: 1234567890, trackId: "abc123", extra: "field" };
      const encoded = Buffer.from(JSON.stringify(cursorObj)).toString("base64url");
      const result = schema.parse(encoded);

      expect(result).toEqual({ created: 1234567890, trackId: "abc123" });
    });

    test("should work with different schema types", () => {
      const simpleSchema = z.object({ id: z.number() });
      const schema = zQueryCursor(simpleSchema);
      const cursorObj = { id: 42 };
      const encoded = buildQueryCursor(cursorObj);
      const result = schema.parse(encoded);

      expect(result).toEqual(cursorObj);
    });
  });

  describe("buildQueryCursor", () => {
    test("should return undefined for empty object", () => {
      const result = buildQueryCursor({});

      expect(result).toBeUndefined();
    });

    test("should handle cursor with various data types", () => {
      const cursorObj = {
        number: 123,
        string: "test",
        boolean: true,
        null: null,
      };
      const encoded = buildQueryCursor(cursorObj);

      expect(encoded).toBeDefined();
      const decoded = Buffer.from(encoded as string, "base64url").toString("utf-8");
      const parsed = JSON.parse(decoded);
      expect(parsed).toEqual(cursorObj);
    });

    test("should handle nested objects", () => {
      const cursorObj = {
        outer: { inner: "value" },
        array: [1, 2, 3],
      };
      const encoded = buildQueryCursor(cursorObj);

      expect(encoded).toBeDefined();
      const decoded = Buffer.from(encoded as string, "base64url").toString("utf-8");
      const parsed = JSON.parse(decoded);
      expect(parsed).toEqual(cursorObj);
    });

    test("should produce URL-safe base64url encoding", () => {
      const cursorObj = { data: "test+with/special=chars" };
      const encoded = buildQueryCursor(cursorObj);

      expect(encoded).toBeDefined();
      expect(encoded).not.toContain("+");
      expect(encoded).not.toContain("/");
      expect(encoded).not.toContain("=");
    });
  });
});
