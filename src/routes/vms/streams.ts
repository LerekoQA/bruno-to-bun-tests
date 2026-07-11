import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getSensorById, getSensorsByIds } from "../../db/queries/sensors";
import { canVmsAccessSensor } from "../../guards/vmsAccess";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { ModelIdSchema } from "../../models/common/modelId";
import { fetchSensorStream } from "../../streaming/client";
import { zQueryId } from "../../util/zodHelpers";

const streamsRouter = new Hono<{ Variables: VmsValidatedVariables }>();

streamsRouter.get("/:sensorId", zValidator("param", z.object({ sensorId: zQueryId })), async c => {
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

    const stream = await fetchSensorStream(sensor);
    if (!stream.ok) {
      return c.json({ errorMessage: stream.message }, stream.status);
    }
    return c.json({ sensorId: sensor.id, hlsUrl: stream.hlsUrl, token: stream.token });
  } catch {
    return c.json({ errorMessage: "Failed to fetch stream" }, 500);
  }
});

streamsRouter.post("/batch", zValidator("json", z.object({ sensorIds: z.array(ModelIdSchema).min(1).max(20) })), async c => {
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

    const stream = await fetchSensorStream(sensor);
    if (!stream.ok) {
      throw Object.assign(new Error(stream.message), { status: stream.status });
    }
    return { sensorId: sensor.id, hlsUrl: stream.hlsUrl, token: stream.token };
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
