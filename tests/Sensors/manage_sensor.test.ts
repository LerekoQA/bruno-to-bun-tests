import { test, expect } from "bun:test";
import { getAccessToken } from "../Login/auth";

const DA_URL = process.env.DA_URL!;
const SITE_ID = process.env.SITE_ID!;

// Skipped: /manage_sensor requires the site to have exactly one hub attached.
// On staging, every site with a hub attached is currently disabled, and every
// enabled site has no hub, so this always fails regardless of SITE_ID. Un-skip
// once staging has an enabled site with an enabled hub attached.
test.skip("POST /manage_sensor", async () => {
  const accessToken = await getAccessToken();
  const timestamp = Date.now();
  const created_sensor_name = `test_${timestamp}`;

  const start = performance.now();

  const response = await fetch(`${DA_URL}/manage_sensor`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      site_id: Number(SITE_ID),
      sensor_suffix_letters: `IPC mac4-${timestamp}`,
      enabled: true,
      human_name: created_sensor_name,
      environment: "residential - exterior",
      ptz: false,
    }),
  });

  const elapsed = performance.now() - start;
  const body = await response.json();

  expect(response.status).toBe(201);
  expect(elapsed).toBeLessThanOrEqual(10000);
  expect(body.success).toBe(true);
  expect(body).toHaveProperty("data");
});
