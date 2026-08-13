import { test, expect } from "bun:test";

const DA_URL = process.env.DA_URL!;

test("POST /refresh_access_token", async () => {
  const loginResponse = await fetch(`${DA_URL}/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      username: process.env.USERNAME,
      password: process.env.PASSWORD,
    }),
  });

  const loginBody = await loginResponse.json();
  const ACCESS_TOKEN = loginBody.access_token;
  const REFRESH_TOKEN = loginBody.refresh_token;

  const start = performance.now();

  const response = await fetch(`${DA_URL}/refresh_access_token`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${REFRESH_TOKEN}`,
    },
  });

  const elapsed = performance.now() - start;
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/json");
  expect(body.success).toBe(true);
  expect(typeof body.access_token).toBe("string");
  expect(elapsed).toBeLessThanOrEqual(10000);

  // ACCESS_TOKEN is refreshed to the new access_token, mirroring
  // bru.setVar("ACCESS_TOKEN", res.body.access_token) in the Bruno collection
  const refreshedAccessToken = body.access_token;
  expect(refreshedAccessToken).not.toBe(ACCESS_TOKEN);
});
