import { z } from "zod";

import type { ModelId } from "./common/modelId";

// Per-sensor health indicator shown over the camera in the live-stream view. Sourced from the
// pre-computed `overall_indicator` inside site_health.metrics.sensors[]. `unknown` covers a sensor
// absent from the latest site_health doc (or a Timescale read failure).
export enum SensorHealthStatus {
  Ok = "ok",
  Warning = "warning",
  Error = "error",
  Unknown = "unknown",
}

// site_health.metrics shape (jsonb keys are snake_case). Only the sensors breakdown is consumed here.
const SiteHealthMetricsSchema = z.object({
  sensors: z
    .array(
      z.object({
        id: z.number(),
        overall_indicator: z.string().nullish(),
      }),
    )
    .nullish(),
});

// Map a raw indicator string onto the enum; anything unrecognised (or missing) → unknown.
export function toSensorHealthStatus(raw: string | null | undefined): SensorHealthStatus {
  switch (raw) {
    case "ok":
      return SensorHealthStatus.Ok;
    case "warning":
      return SensorHealthStatus.Warning;
    case "error":
      return SensorHealthStatus.Error;
    default:
      return SensorHealthStatus.Unknown;
  }
}

// Flatten the latest site_health `metrics` blobs into a per-sensor status map. Each site's doc lists
// its sensors with an overall_indicator; malformed metrics are skipped (that site's sensors fall back
// to `unknown` at lookup time).
export function buildSensorHealthMap(metricsList: unknown[]): Map<ModelId, SensorHealthStatus> {
  const map = new Map<ModelId, SensorHealthStatus>();
  for (const raw of metricsList) {
    const parsed = SiteHealthMetricsSchema.safeParse(raw);
    if (!parsed.success) {
      continue;
    }
    for (const sensor of parsed.data.sensors ?? []) {
      map.set(sensor.id, toSensorHealthStatus(sensor.overall_indicator));
    }
  }
  return map;
}
