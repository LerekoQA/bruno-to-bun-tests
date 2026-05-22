import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { sign } from "hono/jwt";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";

import { getSensorById, getSensorsByIds } from "../../db/queries/sensors";
import { canVmsAccessSensor } from "../../guards/vmsAccess";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { ModelIdSchema } from "../../models/common/modelId";
import { zQueryId } from "../../util/zodHelpers";

const streamsRouter = new Hono<{ Variables: VmsValidatedVariables }>();
const STREAMING_SERVER_URL = process.env.DA_STREAMING_SERVER_URL ?? "";
const STREAMING_JWT_SECRET = process.env.DA_STREAMING_JWT_SECRET ?? "";

const upstreamStreamResponseSchema = z.object({
  hls_url: z.string(),
  token: z.string(),
});

streamsRouter.get("/:sensorId", zValidator("param", z.object({ sensorId: zQueryId })), async c => {
  if (!STREAMING_JWT_SECRET || !STREAMING_SERVER_URL) {
    return c.json({ errorMessage: "streaming service misconfigured" }, 500);
  }

  const { sensorId } = c.req.valid("param");
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");

  try {
    const sensor = await getSensorById(sensorId);
    if (!sensor) {
      return c.json({ errorMessage: "sensor not found" }, 404);
    }

    const hasAccess = await canVmsAccessSensor(sensor.id, userId, orgIds);
    if (!hasAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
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
        return c.json({ errorMessage: body || "streaming service rejected request" }, res.status as ContentfulStatusCode);
      }
      return c.json({ errorMessage: "streaming service unavailable" }, 502);
    }

    const parsed = upstreamStreamResponseSchema.safeParse(await res.json());
    if (!parsed.success) {
      return c.json({ errorMessage: "invalid streaming service response" }, 502);
    }
    return c.json({ sensorId: sensor.id, hlsUrl: parsed.data.hls_url, token: parsed.data.token });
  } catch {
    return c.json({ errorMessage: "Failed to fetch stream" }, 500);
  }
});

streamsRouter.post("/batch", zValidator("json", z.object({ sensorIds: z.array(ModelIdSchema).min(1).max(20) })), async c => {
  if (!STREAMING_JWT_SECRET || !STREAMING_SERVER_URL) {
    return c.json({ errorMessage: "streaming service misconfigured" }, 500);
  }

  const { sensorIds } = c.req.valid("json");
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");

  const sensors = await getSensorsByIds(sensorIds);
  const sensorById = new Map(sensors.map(s => [s.id, s]));

  async function fetchStream(sensorId: number) {
    const sensor = sensorById.get(sensorId);
    if (!sensor) {
      throw Object.assign(new Error("sensor not found"), { status: 404 });
    }

    const hasAccess = await canVmsAccessSensor(sensor.id, userId, orgIds);
    if (!hasAccess) {
      throw Object.assign(new Error("forbidden"), { status: 403 });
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
        throw Object.assign(new Error(body || "streaming service rejected request"), { status: res.status });
      }
      throw Object.assign(new Error("streaming service unavailable"), { status: 502 });
    }

    const parsed = upstreamStreamResponseSchema.safeParse(await res.json());
    if (!parsed.success) {
      throw Object.assign(new Error("invalid streaming service response"), { status: 502 });
    }
    return { sensorId: sensor.id, hlsUrl: parsed.data.hls_url, token: parsed.data.token };
  }

  const results = await Promise.allSettled(sensorIds.map(fetchStream));
  const streams = results.map((r, i) => {
    if (r.status === "fulfilled") {
      return r.value;
    }
    const reason = r.reason as Error & { status?: number };
    return { sensorId: sensorIds[i], error: reason.message, status: reason.status ?? 500 };
  });
  return c.json({ streams });
});

export default streamsRouter;
