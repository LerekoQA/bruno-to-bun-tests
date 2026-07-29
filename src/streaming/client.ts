import { sign } from "hono/jwt";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";

import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "STREAMING-CLIENT" });

const STREAMING_SERVER_URL = process.env.DA_STREAMING_SERVER_URL;
const STREAMING_JWT_SECRET = process.env.DA_STREAMING_JWT_SECRET;

const upstreamStreamResponseSchema = z.object({
  hls_url: z.string(),
  token: z.string(),
});

export type SensorStreamRef = { siteId: number; sensorIdStr: string };

export type SensorStreamResult = { ok: true; hlsUrl: string; token: string } | { ok: false; status: ContentfulStatusCode; message: string };

// Requests an HLS live stream for a sensor from the streaming server (mediamtx RTSP->HLS), authenticated
// with a short-lived JWT scoped to the sensor's site.
export async function fetchSensorStream(sensor: SensorStreamRef): Promise<SensorStreamResult> {
  if (!STREAMING_SERVER_URL || !STREAMING_JWT_SECRET) {
    return { ok: false, status: 500, message: "streaming service misconfigured" };
  }

  const streamingJwt = await sign(
    { user_claims: { site_ids: [sensor.siteId] }, exp: Math.floor(Date.now() / 1000) + 60 },
    STREAMING_JWT_SECRET,
    "HS256",
  );

  const res = await fetch(`${STREAMING_SERVER_URL}/stream?sensor_id_str=${encodeURIComponent(sensor.sensorIdStr)}`, {
    headers: { Authorization: `Bearer ${streamingJwt}` },
  });
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).trim();
    if (res.status >= 400 && res.status < 500) {
      return { ok: false, status: res.status as ContentfulStatusCode, message: body || "streaming service rejected request" };
    }
    logger.warn(`streaming server ${res.status} for ${sensor.sensorIdStr}: ${body}`);
    return { ok: false, status: 502, message: "streaming service unavailable" };
  }

  const parsed = upstreamStreamResponseSchema.safeParse(await res.json());
  if (!parsed.success) {
    return { ok: false, status: 502, message: "invalid streaming service response" };
  }
  return { ok: true, hlsUrl: parsed.data.hls_url, token: parsed.data.token };
}
