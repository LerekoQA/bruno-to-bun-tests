import { afterEach, describe, expect, test } from "bun:test";

import { mintNxRefreshToken } from "../nx/client";
import { restoreFetch, stubFetch } from "./helpers/stubFetch";

const PASSWORD = "s3cret-cloud-password";
const SYSTEM_ID = "1e8e7a3c-1111-2222-3333-444455556666";

afterEach(restoreFetch);

describe("mintNxRefreshToken", () => {
  test("sends the password grant and returns the refresh token", async () => {
    let body: Record<string, string> = {};
    stubFetch((url, rawBody) => {
      body = JSON.parse(String(rawBody)) as Record<string, string>;
      expect(new URL(url).pathname).toBe("/cdb/oauth2/token");
      return Response.json({ access_token: "nxcdb-access", refresh_token: "nxcdb-refresh", expires_in: "86400" });
    });

    const result = await mintNxRefreshToken("svc@deepalert.ai", PASSWORD, SYSTEM_ID);
    expect(result).toEqual({ ok: true, refreshToken: "nxcdb-refresh" });
    expect(body).toEqual({
      grant_type: "password",
      response_type: "token",
      client_id: "3rdParty",
      scope: `cloudSystemId=${SYSTEM_ID}`,
      username: "svc@deepalert.ai",
      password: PASSWORD,
    });
  });

  test("maps a cloud 401 to a credential error that does not echo the password", async () => {
    stubFetch(() => Response.json({ error: "unauthorized" }, { status: 401 }));

    const result = await mintNxRefreshToken("svc@deepalert.ai", PASSWORD, SYSTEM_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(400);
      expect(result.message).toContain("2FA");
      expect(result.message).not.toContain(PASSWORD);
    }
  });

  test("maps a cloud 5xx to a retryable 502", async () => {
    stubFetch(() => Response.json({ error: "internal" }, { status: 503 }));

    const result = await mintNxRefreshToken("svc@deepalert.ai", PASSWORD, SYSTEM_ID);
    expect(result).toMatchObject({ ok: false, status: 502 });
  });

  test("maps a network failure to a retryable 502", async () => {
    stubFetch(() => {
      throw new Error("connect ECONNREFUSED");
    });

    const result = await mintNxRefreshToken("svc@deepalert.ai", PASSWORD, SYSTEM_ID);
    expect(result).toMatchObject({ ok: false, status: 502 });
  });

  test("treats a 200 without a refresh_token as an unexpected response", async () => {
    stubFetch(() => Response.json({ access_token: "nxcdb-access", expires_in: "86400" }));

    const result = await mintNxRefreshToken("svc@deepalert.ai", PASSWORD, SYSTEM_ID);
    expect(result).toMatchObject({ ok: false, status: 502 });
  });
});
