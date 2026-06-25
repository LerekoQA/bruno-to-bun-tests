import { describe, expect, test } from "bun:test";

import { buildSensorHealthMap, SensorHealthStatus, toSensorHealthStatus } from "../models/sensorHealth";

describe("toSensorHealthStatus", () => {
  test("maps known indicators", () => {
    expect(toSensorHealthStatus("ok")).toBe(SensorHealthStatus.Ok);
    expect(toSensorHealthStatus("warning")).toBe(SensorHealthStatus.Warning);
    expect(toSensorHealthStatus("error")).toBe(SensorHealthStatus.Error);
  });

  test("unknown / missing / unrecognised → unknown", () => {
    expect(toSensorHealthStatus("unknown")).toBe(SensorHealthStatus.Unknown);
    expect(toSensorHealthStatus(null)).toBe(SensorHealthStatus.Unknown);
    expect(toSensorHealthStatus(undefined)).toBe(SensorHealthStatus.Unknown);
    expect(toSensorHealthStatus("offline")).toBe(SensorHealthStatus.Unknown);
  });
});

describe("buildSensorHealthMap", () => {
  test("flattens sensors across multiple site metrics blobs", () => {
    const map = buildSensorHealthMap([
      {
        hubs: [{ id: 2 }],
        sensors: [
          { id: 427, overall_indicator: "ok" },
          { id: 4658, overall_indicator: "warning" },
        ],
      },
      { sensors: [{ id: 5445, overall_indicator: "error" }] },
    ]);

    expect(map.get(427)).toBe(SensorHealthStatus.Ok);
    expect(map.get(4658)).toBe(SensorHealthStatus.Warning);
    expect(map.get(5445)).toBe(SensorHealthStatus.Error);
    expect(map.size).toBe(3);
  });

  test("skips malformed / empty metrics without throwing", () => {
    const map = buildSensorHealthMap([
      null,
      undefined,
      {},
      { sensors: null },
      "garbage",
      { sensors: [{ id: 1, overall_indicator: "ok" }] },
    ]);

    expect(map.get(1)).toBe(SensorHealthStatus.Ok);
    expect(map.size).toBe(1);
  });

  test("a sensor not present in any blob is absent (caller defaults to unknown)", () => {
    const map = buildSensorHealthMap([{ sensors: [{ id: 1, overall_indicator: "ok" }] }]);
    expect(map.has(999)).toBe(false);
  });
});
