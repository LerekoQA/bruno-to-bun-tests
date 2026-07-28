import { describe, expect, test } from "bun:test";

import { Hono } from "hono";

import { requestOrigin } from "../util/requestOrigin";

function originFor(headers: Record<string, string>, url = "http://localhost:3000/api/v2.0/events"): Promise<string> {
  const app = new Hono();
  let captured = "";
  app.get("/api/v2.0/events", c => {
    captured = requestOrigin(c);
    return c.text("ok");
  });
  // Hono's `.request()` returns a plain Response (not a Promise) when every handler in the chain
  // is synchronous, so wrap it to await either shape.
  return Promise.resolve(app.request(url, { headers })).then(() => captured);
}

describe("requestOrigin", () => {
  test("uses the request URL origin locally", async () => {
    expect(await originFor({})).toBe("http://localhost:3000");
  });

  test("prefers forwarded proto and host behind a proxy", async () => {
    expect(await originFor({ "x-forwarded-proto": "https", "x-forwarded-host": "manage.staging.deepalert.ai" })).toBe(
      "https://manage.staging.deepalert.ai",
    );
  });

  test("falls back to Host header for host with forwarded proto", async () => {
    expect(await originFor({ "x-forwarded-proto": "https" })).toBe("https://localhost:3000");
  });

  test("takes the first value from comma-joined forwarded headers behind chained proxies", async () => {
    expect(
      await originFor({
        "x-forwarded-proto": "https, http",
        "x-forwarded-host": "manage.staging.deepalert.ai, internal-proxy.local",
      }),
    ).toBe("https://manage.staging.deepalert.ai");
  });
});
