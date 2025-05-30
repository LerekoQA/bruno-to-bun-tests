import { describe, expect, test } from "bun:test";

import { Permissions, type PermissionsMap, Resource, getResourcePermissions, permissionsMapSchema } from "../models/user/permissions";
import { UserRole } from "../models/user/user.role";

describe("Hierarchical Permissions", () => {
  test("Permissions.All should grant all permissions", () => {
    const permissionsMap = permissionsMapSchema.parse({ [UserRole.UserAdmin]: { [Resource.User]: Permissions.All } });
    const permissions = getResourcePermissions(Resource.User, [UserRole.UserAdmin], permissionsMap);

    expect(permissions.has(Permissions.Read)).toBe(true);
    expect(permissions.has(Permissions.Create)).toBe(true);
    expect(permissions.has(Permissions.Update)).toBe(true);
    expect(permissions.has(Permissions.Delete)).toBe(true);
    expect(permissions.size).toBe(4);
  });

  test("Delete permission should grant Read permission", () => {
    const permissionsMap = permissionsMapSchema.parse({ [UserRole.UserAdmin]: { [Resource.User]: Permissions.Delete } });
    const permissions = getResourcePermissions(Resource.User, [UserRole.UserAdmin], permissionsMap);

    expect(permissions.has(Permissions.Delete)).toBe(true);
    expect(permissions.has(Permissions.Read)).toBe(true);
    expect(permissions.has(Permissions.Create)).toBe(false);
    expect(permissions.has(Permissions.Update)).toBe(false);
  });

  test("Update permissions should grant Read permission", () => {
    const permissionsMap = permissionsMapSchema.parse({ [UserRole.UserAdmin]: { [Resource.User]: Permissions.Update } });
    const permissions = getResourcePermissions(Resource.User, [UserRole.UserAdmin], permissionsMap);

    expect(permissions.has(Permissions.Read)).toBe(true);
    expect(permissions.has(Permissions.Create)).toBe(false);
    expect(permissions.has(Permissions.Update)).toBe(true);
    expect(permissions.has(Permissions.Delete)).toBe(false);
  });

  test("Multiple roles should combine permissions correctly", () => {
    const permissionsMap = permissionsMapSchema.parse({
      [UserRole.SiteAdmin]: { [Resource.User]: Permissions.Update },
      [UserRole.SysAdmin]: { [Resource.User]: Permissions.Delete },
    });
    const permissions = getResourcePermissions(Resource.User, [UserRole.SiteAdmin, UserRole.SysAdmin], permissionsMap);

    expect(permissions.has(Permissions.Read)).toBe(true);
    expect(permissions.has(Permissions.Create)).toBe(false);
    expect(permissions.has(Permissions.Update)).toBe(true);
    expect(permissions.has(Permissions.Delete)).toBe(true);
  });

  test("Read permission alone should not grant other permissions", () => {
    const permissionsMap = permissionsMapSchema.parse({ [UserRole.Default]: { [Resource.User]: Permissions.Read } });
    const permissions = getResourcePermissions(Resource.User, [UserRole.Default], permissionsMap);

    expect(permissions.has(Permissions.Read)).toBe(true);
    expect(permissions.has(Permissions.Create)).toBe(false);
    expect(permissions.has(Permissions.Update)).toBe(false);
    expect(permissions.has(Permissions.Delete)).toBe(false);
  });
});
