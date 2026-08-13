import { test, expect, beforeAll } from "bun:test";
import { getAccessToken } from "../Login/auth";

const DA_URL = process.env.DA_URL!;
const SITE_ID = process.env.SITE_ID!;

let created_sensor_id: number;
let created_sensor_name: string;

// Skipped: creating a sensor via /manage_sensor requires the site to have
// exactly one hub attached. On staging, every site with a hub attached is
// currently disabled, and every enabled site has no hub, so this setup step
// always fails regardless of SITE_ID. Un-skip once staging has an enabled
// site with an enabled hub attached.
beforeAll(async () => {
  const accessToken = await getAccessToken();
  const timestamp = Date.now();
  created_sensor_name = `test_${timestamp}`;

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

  const body = await response.json();
  created_sensor_id = body.sensor_id;
});

test.skip("PUT /manage_sensor_enabled", async () => {
  const accessToken = await getAccessToken();
  const start = performance.now();

  const response = await fetch(`${DA_URL}/manage_sensor_enabled`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      sensor_id: created_sensor_id,
      human_name: created_sensor_name,
      enabled: "true",
    }),
  });

  const elapsed = performance.now() - start;
  const body = await response.json();

  expect(response.status).toBe(201);
  expect(body.success).toBe(true);
  expect(elapsed).toBeLessThanOrEqual(10000);
});
