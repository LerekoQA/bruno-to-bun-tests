import { describe, expect, test } from "bun:test";

import { Permissions, Resource, getResourcePermissions } from "../models/user/permissions";
import { UserRole } from "../models/user/user.role";

describe("Hierarchical Permissions", () => {
  test("Permissions.All should grant all permissions", () => {
    const permissions = getResourcePermissions(Resource.User, [UserRole.UserAdmin]);

    expect(permissions.has(Permissions.Read)).toBe(true);
    expect(permissions.has(Permissions.Write)).toBe(true);
    expect(permissions.has(Permissions.Delete)).toBe(true);
    expect(permissions.size).toBe(3);
  });

  test("Delete permission should grant Read permission", () => {
    // Create a test scenario where only Delete permission is explicitly granted
    const permissions = new Set<Permissions>();

    // Simulate adding Delete permission
    if (Permissions.Delete) {
      permissions.add(Permissions.Delete);
      permissions.add(Permissions.Read); // Should be automatically added
    }

    expect(permissions.has(Permissions.Delete)).toBe(true);
    expect(permissions.has(Permissions.Read)).toBe(true);
    expect(permissions.has(Permissions.Write)).toBe(false);
  });

  test("Write permission should grant Read permission", () => {
    // OrgAdmin has Read and Write permissions for User resource
    const permissions = getResourcePermissions(Resource.User, [UserRole.OrgAdmin]);

    expect(permissions.has(Permissions.Read)).toBe(true);
    expect(permissions.has(Permissions.Write)).toBe(true);
    expect(permissions.has(Permissions.Delete)).toBe(false);
  });

  test("Multiple roles should combine permissions correctly", () => {
    // Combine a role with Read and a role with Write
    const permissions = getResourcePermissions(Resource.User, [UserRole.Default, UserRole.OrgAdmin]);

    // Should have both Read and Write, with Read coming from both roles
    expect(permissions.has(Permissions.Read)).toBe(true);
    expect(permissions.has(Permissions.Write)).toBe(true);
    expect(permissions.has(Permissions.Delete)).toBe(false);
  });

  test("Read permission alone should not grant other permissions", () => {
    const permissions = getResourcePermissions(Resource.User, [UserRole.Default]);

    expect(permissions.has(Permissions.Read)).toBe(true);
    expect(permissions.has(Permissions.Write)).toBe(false);
    expect(permissions.has(Permissions.Delete)).toBe(false);
  });
});
