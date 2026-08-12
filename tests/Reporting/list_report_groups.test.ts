import { test, expect } from "bun:test";
import { getAccessToken } from "../helpers/auth";

const DA_URL = process.env.DA_URL!;
const TOP_ORG_ID = process.env.TOP_ORG_ID!;

test("POST /list_report_groups", async () => {
  const accessToken = await getAccessToken();
  const start = performance.now();

  const response = await fetch(`${DA_URL}/list_report_groups`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      top_org_id: Number(TOP_ORG_ID),
    }),
  });

  const elapsed = performance.now() - start;
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body.success).toBe(true);
  expect(elapsed).toBeLessThanOrEqual(10000);
});


