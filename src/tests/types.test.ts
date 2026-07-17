import { describe, expect, test } from "bun:test";

import { getRecordDiff } from "../util/types";

describe("getRecordDiff", () => {
  test("should return changed fields with old values", () => {
    const oldValues = { username: "Alice", enabled: true };
    const newValues = { username: "Bob", enabled: true };

    const result = getRecordDiff(oldValues, newValues);

    expect(result).toEqual({ username: "Bob", usernameOld: "Alice" });
  });

  test("should return multiple changed fields", () => {
    const oldValues = { username: "Alice", firstName: "Alice", lastName: "Smith" };
    const newValues = { username: "Bob", firstName: "Robert", lastName: "Smith" };

    const result = getRecordDiff(oldValues, newValues);

    expect(result).toEqual({
      username: "Bob",
      usernameOld: "Alice",
      firstName: "Robert",
      firstNameOld: "Alice",
    });
  });

  test("should return empty object when no fields changed", () => {
    const oldValues = { username: "Alice", enabled: true };
    const newValues = { username: "Alice", enabled: true };

    const result = getRecordDiff(oldValues, newValues);

    expect(result).toEqual({});
  });

  test("should handle partial updates (newValues subset of oldValues)", () => {
    const oldValues = { username: "Alice", firstName: "Alice", lastName: "Smith", enabled: true };
    const newValues = { firstName: "Alicia" };

    const result = getRecordDiff(oldValues, newValues);

    expect(result).toEqual({ firstName: "Alicia", firstNameOld: "Alice" });
  });

  test("should handle null and undefined values", () => {
    const oldValues: { email: string | null; phone: string | null } = { email: "alice@example.com", phone: null };
    const newValues: { email: string | null; phone: string | null } = { email: null, phone: "123-456" };

    const result = getRecordDiff(oldValues, newValues);

    expect(result).toEqual({
      email: null,
      emailOld: "alice@example.com",
      phone: "123-456",
      phoneOld: null,
    });
  });

  // Not entirely sure if we should be using deep equality here, but for now we just confirm shallow equality checks
  test("should use strict equality (not deep equality)", () => {
    const oldArray = [1, 2, 3];
    const newArray = [1, 2, 3];
    const oldValues = { items: oldArray };
    const newValues = { items: newArray };

    const result = getRecordDiff(oldValues, newValues);

    // Arrays are different references, so they should be considered changed
    expect(result).toEqual({ items: newArray, itemsOld: oldArray });
  });

  test("should handle empty objects", () => {
    const result = getRecordDiff({}, {});

    expect(result).toEqual({});
  });
});
