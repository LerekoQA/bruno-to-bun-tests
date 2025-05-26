import { expect, test } from "bun:test";
import { version } from "../../package.json";
import app from "../index";

test("app alive endpoint works", async () => {
  const res = await app.request("/api/v2.0/public/alive");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ name: "management_rest_prototype", version });
});
