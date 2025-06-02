import { describe, expect, test } from "bun:test";
import type { ModelId } from "../models/common/modelId";
import { calculateOrgTree, isParentOrg } from "../util/orgTree";

describe("calculateOrgTree", () => {
  const filterNulls = (orgTree: (number | null)[]) => orgTree.filter(id => id !== null);

  test("should create orgTree with parent's tree plus new org ID", () => {
    const parentOrgTree = [1, 2, 3];
    const newOrgId: ModelId = 4;

    const result = calculateOrgTree(parentOrgTree, newOrgId);
    const filteredResult = filterNulls(result);

    expect(filteredResult).toEqual([1, 2, 3, 4]);
    expect(result.length).toBe(15);
  });

  test("should filter out null values from parent orgTree", () => {
    const parentOrgTree = [1, 2, null, 3, null];
    const newOrgId: ModelId = 5;

    // @ts-expect-error passing nulls in
    const result = calculateOrgTree(parentOrgTree, newOrgId);
    const filteredResult = filterNulls(result);

    expect(filteredResult).toEqual([1, 2, 3, 5]);
    expect(result.length).toBe(15);
  });

  test("should handle empty parent orgTree", () => {
    const parentOrgTree: number[] = [];
    const newOrgId: ModelId = 1;

    const result = calculateOrgTree(parentOrgTree, newOrgId);
    const filteredResult = filterNulls(result);

    expect(filteredResult).toEqual([1]);
    expect(result.length).toBe(15);
  });

  test("should handle parent orgTree with only null values", () => {
    const parentOrgTree = [null, null, null];
    const newOrgId: ModelId = 7;

    // @ts-expect-error passing nulls in
    const result = calculateOrgTree(parentOrgTree, newOrgId);
    const filteredResult = filterNulls(result);

    expect(filteredResult).toEqual([7]);
    expect(result.length).toBe(15);
  });

  test("should handle large parent orgTree (near max depth)", () => {
    const parentOrgTree = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
    const newOrgId: ModelId = 15;

    const result = calculateOrgTree(parentOrgTree, newOrgId);

    expect(result).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(result.length).toBe(15);
  });

  test("should handle parent orgTree with mixed valid numbers and nulls", () => {
    const parentOrgTree = [1, null, 3, null, 5, null, null, 8];
    const newOrgId: ModelId = 9;

    // @ts-expect-error passing nulls in
    const result = calculateOrgTree(parentOrgTree, newOrgId);
    const filteredResult = filterNulls(result);

    expect(filteredResult).toEqual([1, 3, 5, 8, 9]);
    expect(result.length).toBe(15);
  });
});

describe("isParentOrg", () => {
  test("should return true when parentOrgId is second to last in orgTree", () => {
    const parentOrgId: ModelId = 3;
    const orgTree = [1, 2, 3, 4];

    const result = isParentOrg(parentOrgId, orgTree);

    expect(result).toBe(true);
  });

  test("should return false when parentOrgId is not second to last in orgTree", () => {
    const parentOrgId: ModelId = 2;
    const orgTree = [1, 2, 3, 4];

    const result = isParentOrg(parentOrgId, orgTree);

    expect(result).toBe(false);
  });

  test("should return false when parentOrgId is not in orgTree", () => {
    const parentOrgId: ModelId = 5;
    const orgTree = [1, 2, 3, 4];

    const result = isParentOrg(parentOrgId, orgTree);

    expect(result).toBe(false);
  });

  test("should return false when orgTree has length less than 2", () => {
    const parentOrgId: ModelId = 1;
    const orgTree = [1];

    const result = isParentOrg(parentOrgId, orgTree);

    expect(result).toBe(false);
  });

  test("should return false when orgTree is empty", () => {
    const parentOrgId: ModelId = 1;
    const orgTree: number[] = [];

    const result = isParentOrg(parentOrgId, orgTree);

    expect(result).toBe(false);
  });

  test("should return true for minimum valid case (length 2)", () => {
    const parentOrgId: ModelId = 1;
    const orgTree = [1, 2];

    const result = isParentOrg(parentOrgId, orgTree);

    expect(result).toBe(true);
  });

  test("should return true when parentOrgId is in correct position despite appearing elsewhere", () => {
    const parentOrgId: ModelId = 2;
    const orgTree = [1, 2, 3, 2, 5];
    const result = isParentOrg(parentOrgId, orgTree);

    expect(result).toBe(true); // lastIndexOf returns last occurrence (index 3)
  });

  test("should return false when parentOrgId is in correct position but also appears last", () => {
    const parentOrgId: ModelId = 2;
    const orgTree = [1, 2, 3, 2, 2];

    const result = isParentOrg(parentOrgId, orgTree);

    expect(result).toBe(false); // lastIndexOf will pick up the 2 at the end
  });

  test("should return false when parentOrgId is the last element", () => {
    const parentOrgId: ModelId = 4;
    const orgTree = [1, 2, 3, 4];

    const result = isParentOrg(parentOrgId, orgTree);

    expect(result).toBe(false);
  });

  test("should handle long orgTree correctly", () => {
    const parentOrgId: ModelId = 13;
    const orgTree = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

    const result = isParentOrg(parentOrgId, orgTree);

    expect(result).toBe(true);
  });
});
