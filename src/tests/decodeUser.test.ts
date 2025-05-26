import { beforeEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { sign } from "hono/jwt";
import type { JWTPayload } from "hono/utils/jwt/types";
import { type ValidatedVariables, decodeUser } from "../middleware/decodeUser";
import type { UserClaimsModel, UserModel } from "../models/user/user.model";
import { UserRole } from "../models/user/user.role";

// Set up test environment variable for JWT secret
process.env.DA_JWT_SECRET_KEY = "mysigningsecret";

type ResponseType = { success: boolean; error?: string; user: UserModel; claims: UserClaimsModel; tokenType: string };

describe("decodeUser middleware", () => {
  let app: Hono<{ Variables: ValidatedVariables }>;
  const secret = process.env.DA_JWT_SECRET_KEY;

  beforeEach(() => {
    app = new Hono<{ Variables: ValidatedVariables }>();
    app.use("*", decodeUser);
    app.get("/test", c => c.json({ success: true, user: c.get("user"), claims: c.get("claims"), tokenType: c.get("tokenType") }));
  });

  const makeRequest = async (payload: JWTPayload) => {
    return app.request("/test", {
      headers: { Authorization: `Bearer ${await sign(payload, secret)}` },
    });
  };

  test("should return 401 when identity is missing", async () => {
    const payload = {
      user_claims: {
        roles: [UserRole.Default],
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      type: "access",
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ResponseType;
    expect(body.error).toBe("Invalid or expired token");
  });

  test("should return 401 when userClaims roles array is empty", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      user_claims: {
        roles: [],
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      type: "access",
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ResponseType;
    expect(body.error).toBe("Invalid or expired token");
  });

  test("should return 401 when identity has missing required fields", async () => {
    const payload = {
      identity: {
        user_id: 123,
        // missing username, first_name, last_name, entry_org_id
      },
      user_claims: {
        roles: [UserRole.Default],
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      type: "access",
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ResponseType;
    expect(body.error).toBe("Invalid or expired token");
  });

  test("should return 401 when identity has invalid data types", async () => {
    const payload = {
      identity: {
        user_id: "123", // should be number
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      user_claims: {
        roles: [UserRole.Default],
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      type: "access",
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ResponseType;
    expect(body.error).toBe("Invalid or expired token");
  });

  test("should return 401 when userClaims is missing", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      type: "access",
    };

    const res = await makeRequest(payload);

    expect(res.status).toBe(401);
    const body = (await res.json()) as ResponseType;
    expect(body.error).toBe("Invalid or expired token");
  });

  test("should return 401 when userClaims has missing required fields", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      user_claims: {
        roles: [UserRole.Default],
        // missing entry_org_id, entry_org_level, entry_orgs
      },
      type: "access",
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ResponseType;
    expect(body.error).toBe("Invalid or expired token");
  });

  test("should return 401 when userClaims has invalid roles array", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      user_claims: {
        roles: "invalid_role", // should be array
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      type: "access",
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ResponseType;
    expect(body.error).toBe("Invalid or expired token");
  });

  test("should return 401 when userClaims has invalid entry_org_level", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      user_claims: {
        roles: [UserRole.Default],
        entry_org_id: 456,
        entry_org_level: -1, // should be non-negative
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      type: "access",
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ResponseType;
    expect(body.error).toBe("Invalid or expired token");
  });

  test("should return 401 when userClaims has malformed entry_orgs", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      user_claims: {
        roles: [UserRole.Default],
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            // missing name field
          },
        ],
      },
      type: "access",
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ResponseType;
    expect(body.error).toBe("Invalid or expired token");
  });

  test("should return 401 when type field is missing", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      user_claims: {
        roles: [UserRole.Default],
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      // missing type field
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ResponseType;
    expect(body.error).toBe("Invalid or expired token");
  });

  test("should return 401 when type field is not a string", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      user_claims: {
        roles: [UserRole.Default],
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      type: 123, // should be string
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(401);
  });

  test("should succeed even with extra fields", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
        extra_field: {
          nested: {
            deeply: "allowed",
          },
        },
      },
      user_claims: {
        roles: [UserRole.Default],
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      type: "access",
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(200);
  });

  test("should filter out invalid role values (not reject them)", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      user_claims: {
        roles: ["invalid_role_that_does_not_exist", UserRole.Default], // invalid role will be filtered out
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      type: "access",
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(200);
    const body = (await res.json()) as ResponseType;
    expect(body.success).toBe(true);
    expect(body.claims.roles).toEqual([UserRole.Default]);
  });

  test("should succeed with valid payload", async () => {
    const payload = {
      identity: {
        user_id: 123,
        username: "testuser",
        first_name: "Test",
        last_name: "User",
        entry_org_id: 456,
      },
      user_claims: {
        roles: [UserRole.Default],
        entry_org_id: 456,
        entry_org_level: 1,
        entry_orgs: [
          {
            id: 456,
            name: "Test Organization",
          },
        ],
      },
      type: "access",
      fresh: true,
    };

    const res = await makeRequest(payload);
    expect(res.status).toBe(200);
    const body = (await res.json()) as ResponseType;
    expect(body.success).toBe(true);

    // Verify that the valid payload data was passed through after case conversion
    expect(body.user).toEqual({
      userId: 123,
      username: "testuser",
      firstName: "Test",
      lastName: "User",
      entryOrgId: 456,
    });

    expect(body.claims).toEqual({
      roles: [UserRole.Default],
      entryOrgId: 456,
      entryOrgLevel: 1,
      entryOrgs: [
        {
          id: 456,
          name: "Test Organization",
        },
      ],
    });

    expect(body.tokenType).toBe("access");
  });
});
