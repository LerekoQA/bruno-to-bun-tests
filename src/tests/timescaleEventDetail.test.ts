import { describe, expect, test } from "bun:test";
import { z } from "zod";

import type { AlertRow } from "../db/schemas/timescale/alert";
import type { EventRow } from "../db/schemas/timescale/event";
import type { EventFlagRow } from "../db/schemas/timescale/eventFlags";
import type { EventReviewRow } from "../db/schemas/timescale/eventReview";
import type { InferenceRow } from "../db/schemas/timescale/inference";
import { uuidv7UpperBound } from "../util/uuidv7";
import { mapAlertRowToDetail, mapEventRowToDetail, mapInferenceRowToDetail } from "../util/timescaleEventDetail";

// Vendored required-field mirror of the frontend contract (management_gui schemas).
const FeAlert = z.object({
  classLabel: z.string(),
  message: z.string(),
  shortMessage: z.string(),
  alertType: z.string(),
  id: z.string(),
  trackId: z.string(),
  alertGui: z.boolean(),
  alertImageHeight: z.number(),
  alertImageWidth: z.number(),
  created: z.number(),
  filePath: z.string(),
  orgId: z.number(),
  probability: z.number(),
  reviewStatus: z.string(),
  reviewLogs: z.array(z.unknown()),
  s3Bucket: z.string(),
  s3BucketSecondary: z.string(),
  s3Url: z.string(),
  s3UrlSecondary: z.string(),
  sensorEvent: z.number(),
  sensorHumanName: z.string(),
  sensorId: z.number(),
  sensorIdStr: z.string(),
  siteId: z.number(),
  siteName: z.string(),
  timezoneStr: z.string(),
  triggeredRuleEvals: z.array(z.string()),
  vaFilename: z.string(),
  vfFilename: z.string(),
  mediaUrl: z.string(),
});
const FeInference = z.object({
  id: z.string(),
  trackId: z.string(),
  created: z.number(),
  classifier: z.string(),
  recordType: z.string(),
  vfImageWidth: z.number(),
  vfImageHeight: z.number(),
  vfFilename: z.string(),
  s3Url: z.string(),
  s3Bucket: z.string(),
  filePath: z.string(),
  mediaUrl: z.string(),
  startByte: z.number(),
  endByte: z.number(),
  objectDetections: z.array(z.unknown()),
});
const FeEvent = z.object({
  created: z.number(),
  sensorEvent: z.number(),
  sensorHumanName: z.string(),
  trackId: z.string(),
  sensorIdStr: z.string(),
  alert: z.boolean(),
  sensorId: z.number(),
  orgId: z.number(),
  siteId: z.number(),
  siteName: z.string(),
  nativeDepth: z.number(),
  nativeHeight: z.number(),
  nativeWidth: z.number(),
});

const names = { sensorIdStr: "cam1", sensorHumanName: "Front", siteName: "Site A" };

const eventRow = (over: Partial<EventRow> = {}): EventRow => ({
  id: uuidv7UpperBound(1_700_000_000_000),
  trackId: "cam1_20231114_220000.000000_x_track_1",
  sensorEvent: new Date(1_700_000_005_000),
  lastUpdated: null,
  alert: true,
  sensorId: 7,
  siteId: 3,
  orgId: 2,
  nativeWidth: null,
  nativeHeight: null,
  nativeDepth: null,
  alertConfigIds: null,
  alertConfigTypes: null,
  alertConfigTypesAlerted: null,
  ...over,
});

const alertRow = (over: Partial<AlertRow> = {}): AlertRow => ({
  id: uuidv7UpperBound(1_700_000_001_000),
  eventId: eventRow().id,
  lastUpdated: null,
  alertConfigId: null,
  triggeredRuleEvals: null,
  classLabel: null,
  probability: null,
  message: null,
  shortMessage: null,
  timezoneStr: null,
  sensorId: 7,
  siteId: 3,
  orgId: 2,
  alertImageHeight: null,
  alertImageWidth: null,
  vfFilename: null,
  vaFilename: null,
  s3Url: null,
  s3Bucket: null,
  s3UrlSecondary: null,
  s3BucketSecondary: null,
  filePath: null,
  firstViewedUsername: null,
  firstViewedUserId: null,
  firstViewedTimestamp: null,
  suppressFlag: null,
  alertGui: null,
  priority: null,
  priorityReason: null,
  recommendedAction: null,
  observations: null,
  auraCalloutTag: null,
  auraCalloutStatus: null,
  alertType: "analytics",
  alertConfigType: null,
  ...over,
});

const inferenceRow = (over: Partial<InferenceRow> = {}): InferenceRow => ({
  id: uuidv7UpperBound(1_700_000_002_000),
  eventId: eventRow().id,
  classifier: "yolo",
  recordType: "inference",
  sensorId: 7,
  siteId: 3,
  orgId: 2,
  vfFilename: "f.jpg",
  vfImageHeight: 100,
  vfImageWidth: 200,
  s3Url: "s3://x",
  s3Bucket: "b",
  filePath: "/p",
  startByte: 0,
  endByte: 10,
  objectDetections: [["person", 0.9, 1, 2, 3, 4]],
  vehicleRecognitions: null,
  llmResult: null,
  detectionClasses: null,
  detectionProbabilities: null,
  detectionBoxes: null,
  ...over,
});

describe("mapEventRowToDetail", () => {
  test("maps core fields, defaults null native dims to 0, derives created", () => {
    const out = mapEventRowToDetail(eventRow(), names);
    expect(FeEvent.parse(out)).toBeTruthy();
    expect(out.created).toBe(1_700_000_000_000);
    expect(out.nativeWidth).toBe(0);
    expect(out.siteName).toBe("Site A");
  });
});

describe("mapAlertRowToDetail", () => {
  test("satisfies the FE alert contract with null columns defaulted", () => {
    const out = { ...mapAlertRowToDetail(alertRow(), { event: eventRow(), names }), mediaUrl: "http://m" };
    expect(FeAlert.parse(out)).toBeTruthy();
    expect(out.reviewStatus).toBe("unreviewed");
    expect(out.classLabel).toBe("");
    expect(out.sensorEvent).toBe(1_700_000_005_000);
    expect(out.improveAccuracyFlag).toBeUndefined();
  });

  test("passes AlertIQ fields through, omitting null columns", () => {
    const out = mapAlertRowToDetail(
      alertRow({
        priority: "high",
        priorityReason: "person detected after hours",
        recommendedAction: "escalate",
        observations: ["person at gate", "vehicle idling"],
      }),
      { event: eventRow(), names },
    );
    expect(out.priority).toBe("high");
    expect(out.priorityReason).toBe("person detected after hours");
    expect(out.recommendedAction).toBe("escalate");
    expect(out.observations).toEqual(["person at gate", "vehicle idling"]);

    const defaulted = mapAlertRowToDetail(alertRow(), { event: eventRow(), names });
    expect(defaulted.priority).toBeUndefined();
    expect(defaulted.observations).toBeUndefined();
  });

  test("reads review status and improve flag from joined rows", () => {
    const review = { reviewStatus: "escalated", reviewableId: alertRow().id } as EventReviewRow;
    const flag = { flaggedByUsername: "ana", flaggedByUserId: 5, flaggedAt: new Date(1), flagReason: "wrong" } as EventFlagRow;
    const out = mapAlertRowToDetail(alertRow(), { event: eventRow(), names, review, flag });
    expect(out.reviewStatus).toBe("escalated");
    expect(out.improveAccuracyFlag).toBe(true);
    expect(out.improveAccuracyUsername).toBe("ana");
    expect(out.reasonForFlag).toBe("wrong");
  });
});

describe("mapInferenceRowToDetail", () => {
  test("uses event trackId, normalizes detections, defaults nulls", () => {
    const out = { ...mapInferenceRowToDetail(inferenceRow(), { trackId: eventRow().trackId }), mediaUrl: "http://m" };
    expect(FeInference.parse(out)).toBeTruthy();
    expect(out.trackId).toBe(eventRow().trackId);
    expect(out.objectDetections).toEqual([{ inferenceClass: "person", inferenceProbability: 0.9, x0: 1, y0: 2, x1: 3, y1: 4 }]);
  });
});
