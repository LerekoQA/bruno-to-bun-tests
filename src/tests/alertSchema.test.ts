import { describe, expect, test } from "bun:test";

import { AlertSchema } from "../models/elastic/alert";

// Minimal doc satisfying AlertSchema's required fields; the aura tag is varied per test.
const baseDoc = {
  id: "0198c1f0-0000-7000-8000-000000000001",
  index: "da_alerts_2026-7",
  trackId: "0198c1f0-0000-7000-8000-000000000001",
  alertConfigType: "object",
  alertGui: true,
  alertImageHeight: 1080,
  alertImageWidth: 1920,
  alertType: "object",
  created: 1753534102000,
  filePath: "/foo",
  hubId: 1,
  hubIdStr: "1",
  lastUpdated: 1753534102000,
  orgId: 1,
  reviewStatus: "unreviewed",
  s3Bucket: "bucket",
  s3Url: "https://example.invalid/a.jpg",
  sensorEvent: 1753534102000,
  sensorHumanName: "Cam 1",
  sensorId: 2,
  sensorIdStr: "2",
  siteId: 3,
  siteName: "Site",
  triggeredRuleEvals: [],
  vaFilename: "a.jpg",
};

describe("AlertSchema auraCalloutTag", () => {
  // The python alerting_rest_server writes the raw numeric AURA callout id into the
  // keyword-mapped `aura_callout_tag`, so ES _source hands back a number.
  test("accepts a numeric aura callout tag and normalizes it to a string", () => {
    const parsed = AlertSchema.parse({ ...baseDoc, auraCalloutTag: 217553 });
    expect(parsed.auraCalloutTag).toBe("217553");
  });

  test("leaves a string aura callout tag untouched", () => {
    const parsed = AlertSchema.parse({ ...baseDoc, auraCalloutTag: "217553" });
    expect(parsed.auraCalloutTag).toBe("217553");
  });

  test("leaves an absent aura callout tag undefined", () => {
    const parsed = AlertSchema.parse(baseDoc);
    expect(parsed.auraCalloutTag).toBeUndefined();
  });
});
