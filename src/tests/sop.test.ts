import { describe, expect, test } from "bun:test";

import { extractSensorSop, extractSiteSop } from "../util/sop";

describe("extractSensorSop", () => {
  test("returns the camera-specific SOP when one exists for the sensor", () => {
    const meta = { sop: JSON.stringify({ site_sop: ["site-wide"], camera_sop: [{ sensor_id_str: "s1", sop_list: ["s1-specific"] }] }) };
    expect(extractSensorSop(meta, "s1")).toEqual(["s1-specific"]);
  });

  test("returns an empty list, not the site SOP, when the sensor has no SOP of its own (BAC-168 revert)", () => {
    const meta = { sop: JSON.stringify({ site_sop: ["site-wide"], camera_sop: [] }) };
    expect(extractSensorSop(meta, "s1")).toEqual([]);
  });

  test("returns an empty list when the sensor has no matching camera_sop entry at all", () => {
    const meta = {
      sop: JSON.stringify({ site_sop: ["site-wide"], camera_sop: [{ sensor_id_str: "other", sop_list: ["other-specific"] }] }),
    };
    expect(extractSensorSop(meta, "s1")).toEqual([]);
  });

  test("returns an empty list when meta.sop is missing", () => {
    expect(extractSensorSop({}, "s1")).toEqual([]);
  });
});

describe("extractSiteSop", () => {
  test("still returns the site SOP independently of any sensor", () => {
    const meta = { sop: JSON.stringify({ site_sop: ["site-wide"], camera_sop: [{ sensor_id_str: "s1", sop_list: ["s1-specific"] }] }) };
    expect(extractSiteSop(meta)).toEqual(["site-wide"]);
  });
});
