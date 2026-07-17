import { describe, expect, test } from "bun:test";

import type { AlertChangeRow } from "../db/queries/timescale/alert";
import { dedupKey, toStreamAlertRow } from "../realtime/alertStream/streamPayload";
import { uuidv7ToMs } from "../util/uuidv7";

const ID = "0190aaaa-0000-7000-8000-000000000000";

const changeRow = (over: Partial<AlertChangeRow> = {}): AlertChangeRow => ({
  id: ID,
  eventId: "",
  lastUpdated: null,
  reviewId: null,
  reviewStatus: null,
  flagId: null,
  lastUpdatedBy: null,
  classLabel: "person",
  message: null,
  shortMessage: null,
  alertType: "object",
  priority: null,
  priorityReason: null,
  recommendedAction: null,
  observations: null,
  probability: 0.9,
  sensorId: 7,
  siteId: 3,
  orgId: 2,
  alertImageHeight: 1080,
  alertImageWidth: 1920,
  timezoneStr: "UTC",
  auraCalloutTag: null,
  auraCalloutStatus: null,
  suppressFlag: null,
  filePath: "p",
  vaFilename: "va.jpg",
  s3Bucket: "bucket",
  ...over,
});

describe("toStreamAlertRow", () => {
  test("derives created from the id (via uuidv7ToMs) and defaults reviewStatus to unreviewed", () => {
    const row = toStreamAlertRow(changeRow());
    expect(row.created).toBe(uuidv7ToMs(ID));
    expect(row.reviewStatus).toBe("unreviewed");
    expect("reviewId" in row).toBe(false);
    expect("lastUpdated" in row).toBe(false);
    expect("flagId" in row).toBe(false);
    expect(row.filePath).toBe("p");
  });

  test("uses the actual latest review status when present", () => {
    expect(toStreamAlertRow(changeRow({ reviewStatus: "escalated" })).reviewStatus).toBe("escalated");
  });

  test("carries lastUpdatedBy when a user is recorded", () => {
    expect(toStreamAlertRow(changeRow({ lastUpdatedBy: 42 })).lastUpdatedBy).toBe(42);
  });

  test("omits lastUpdatedBy when no user is recorded", () => {
    expect("lastUpdatedBy" in toStreamAlertRow(changeRow({ lastUpdatedBy: null }))).toBe(false);
  });

  test("carries lastUpdatedAt as epoch ms when the row was updated", () => {
    expect(toStreamAlertRow(changeRow({ lastUpdated: new Date(1500) })).lastUpdatedAt).toBe(1500);
  });

  test("omits lastUpdatedAt for a never-updated alert (lastUpdated null)", () => {
    expect("lastUpdatedAt" in toStreamAlertRow(changeRow({ lastUpdated: null }))).toBe(false);
  });
});

describe("dedupKey", () => {
  test("captures id, lastUpdated, reviewId and flagId", () => {
    expect(dedupKey(changeRow({ lastUpdated: new Date(5), reviewId: "r1", flagId: "f1" }))).toBe(`seen:${ID}:5:r1:f1`);
  });

  test("a new review produces a different key", () => {
    expect(dedupKey(changeRow({ reviewId: "r1" }))).not.toBe(dedupKey(changeRow({ reviewId: "r2" })));
  });

  test("nulls collapse to stable empty segments", () => {
    expect(dedupKey(changeRow())).toBe(`seen:${ID}:0::`);
  });
});
