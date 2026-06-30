import { describe, expect, test } from "bun:test";
import { StreamAlertRowSchema } from "../models/realtime/alert.model";
import { AlertEventSchema } from "../models/realtime/event.model";
import { VmsAlertSchema } from "../models/vms/alert.model";

const streamRow = {
  id: "0190aaaa-0000-7000-8000-000000000000",
  eventId: "0190aaaa-0000-7000-8000-0000000000ff",
  created: 1_700_000_000_000,
  reviewStatus: "unreviewed",
  classLabel: "person",
  message: null,
  shortMessage: null,
  alertType: "object",
  priority: null,
  priorityReason: null,
  recommendedAction: null,
  alertIqConfidence: null,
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
  filePath: "p/2023",
  vaFilename: "va.jpg",
  s3Bucket: "bucket",
};

describe("realtime alert models", () => {
  test("StreamAlertRowSchema accepts a projected change row", () => {
    expect(StreamAlertRowSchema.parse(streamRow).siteId).toBe(3);
  });

  test("VmsAlertListItem drops storage fields and adds enriched fields", () => {
    const { filePath, vaFilename, s3Bucket, ...rest } = streamRow;
    const item = VmsAlertSchema.parse({
      ...rest,
      sensorHumanName: "Front Door",
      thumbnailUrl: "https://x/thumb",
      imageUrl: "https://x/img",
    });
    expect(item.sensorHumanName).toBe("Front Door");
    expect("filePath" in item).toBe(false);
  });

  test("AlertEventSchema wraps an array of list items", () => {
    const { filePath, vaFilename, s3Bucket, ...rest } = streamRow;
    const ev = AlertEventSchema.parse({
      type: "alert",
      alerts: [{ ...rest, sensorHumanName: null, thumbnailUrl: null, imageUrl: null }],
    });
    expect(ev.alerts).toHaveLength(1);
  });
});
