import { describe, expect, test } from "bun:test";

import type { AlertListRow } from "../db/queries/timescale/event";
import type { EventRow } from "../db/schemas/timescale/event";
import { TimescaleCursorSchema } from "../models/common/modelId";
import { EventImageSourceType } from "../models/events/share";
import type { AlertMediaRow, InferenceMediaRow } from "../util/eventMedia";
import { attachEventMedia, mapAlertRowToListItem, mapEventRowToListItem } from "../util/timescaleEvents";
import { uuidv7UpperBound } from "../util/uuidv7";
import { buildQueryCursor, zQueryCursor } from "../util/zodHelpers";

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

describe("mapEventRowToListItem", () => {
  test("derives created from the UUIDv7 id and resolves names from maps", () => {
    const row = eventRow();
    const item = mapEventRowToListItem(row, new Map([[3, "Site A"]]), new Map([[7, { sensorIdStr: "cam1", humanName: "Front" }]]));
    expect(item.created).toBe(1_700_000_000_000);
    expect(item.sensorEvent).toBe(1_700_000_005_000);
    expect(item.siteName).toBe("Site A");
    expect(item.sensorIdStr).toBe("cam1");
    expect(item.sensorHumanName).toBe("Front");
    expect(item.trackId).toBe(row.trackId);
    expect(item.alert).toBe(true);
  });

  test("falls back when name maps are missing entries", () => {
    const item = mapEventRowToListItem(eventRow({ sensorId: 99, siteId: 88 }), new Map(), new Map());
    expect(item.siteName).toBe("");
    expect(item.sensorIdStr).toBe("99");
    expect(item.sensorHumanName).toBe("");
  });

  test("emits the UUIDv7 id from the row", () => {
    const row = eventRow();
    const item = mapEventRowToListItem(row, new Map(), new Map());
    expect(item.id).toBe(row.id);
  });

  test("resolves orgName from the org names map", () => {
    const row = eventRow({ orgId: 2 });
    const item = mapEventRowToListItem(row, new Map(), new Map(), new Map([[2, "Acme Corp"]]));
    expect(item.orgName).toBe("Acme Corp");
  });

  test("leaves orgName undefined when the org names map is missing the entry or omitted", () => {
    const row = eventRow({ orgId: 2 });
    expect(mapEventRowToListItem(row, new Map(), new Map(), new Map()).orgName).toBeUndefined();
    expect(mapEventRowToListItem(row, new Map(), new Map()).orgName).toBeUndefined();
  });
});

describe("mapAlertRowToListItem", () => {
  const alertRow = (over: Partial<AlertListRow> = {}): AlertListRow => ({
    eventId: "e",
    id: "a-id",
    classLabel: "person",
    message: "msg",
    shortMessage: "short",
    alertType: "analytics",
    reasonForFlag: "QA Testing",
    improveAccuracyFlag: true,
    improveAccuracyUsername: "tester",
    improveAccuracyTimestamp: new Date("2026-06-23T08:00:00.000Z"),
    ...over,
  });

  test("fills trackId from the event and maps fields", () => {
    const item = mapAlertRowToListItem(alertRow(), "track-123");
    expect(item.trackId).toBe("track-123");
    expect(item.id).toBe("a-id");
    expect(item.alertType).toBe("analytics");
    expect(item.classLabel).toBe("person");
    expect(item.reasonForFlag).toBe("QA Testing");
    expect(item.improveAccuracyFlag).toBe(true);
    expect(item.improveAccuracyUsername).toBe("tester");
    expect(item.improveAccuracyTimestamp).toBe(new Date("2026-06-23T08:00:00.000Z").getTime());
  });

  test("defaults alertType to empty string and drops null optionals", () => {
    const item = mapAlertRowToListItem(
      alertRow({
        alertType: null,
        classLabel: null,
        reasonForFlag: null,
        improveAccuracyUsername: null,
        improveAccuracyTimestamp: null,
      }),
      "t",
    );
    expect(item.alertType).toBe("");
    expect(item.classLabel).toBeUndefined();
    expect(item.reasonForFlag).toBeUndefined();
    expect(item.improveAccuracyUsername).toBeUndefined();
    expect(item.improveAccuracyTimestamp).toBeUndefined();
  });

  test("passes through the improve-accuracy flag as a boolean", () => {
    expect(mapAlertRowToListItem(alertRow({ improveAccuracyFlag: false }), "t").improveAccuracyFlag).toBe(false);
    expect(mapAlertRowToListItem(alertRow({ improveAccuracyFlag: true }), "t").improveAccuracyFlag).toBe(true);
  });

  test("converts the improve-accuracy timestamp to epoch millis", () => {
    const flaggedAt = new Date("2026-01-15T12:34:56.000Z");
    const item = mapAlertRowToListItem(alertRow({ improveAccuracyTimestamp: flaggedAt }), "t");
    expect(item.improveAccuracyTimestamp).toBe(flaggedAt.getTime());
  });
});

describe("attachEventMedia", () => {
  const alertMedia = (eventId: string, id: string): AlertMediaRow => ({
    eventId,
    id,
    filePath: "p",
    vaFilename: `${id}.jpg`,
    s3Bucket: "b",
    s3BucketSecondary: null,
    alertImageWidth: 100,
    alertImageHeight: 50,
  });
  const inferenceMedia = (eventId: string, id: string, over: Partial<InferenceMediaRow> = {}): InferenceMediaRow => ({
    eventId,
    id,
    vfFilename: `${id}.jpg`,
    vfImageWidth: 100,
    vfImageHeight: 50,
    s3Url: "https://s3",
    s3Bucket: "b",
    filePath: "p",
    startByte: 0,
    endByte: 9,
    objectDetections: null,
    ...over,
  });

  test("attaches capped media per event; events without rows get no media field", async () => {
    const events = [
      { id: "ev1", trackId: "t1" },
      { id: "ev2", trackId: "t2" },
    ];
    const alertsByEvent = new Map([["ev1", [alertMedia("ev1", "a1")]]]);
    const inferencesByEvent = new Map([["ev1", [inferenceMedia("ev1", "i1"), inferenceMedia("ev1", "i2")]]]);

    const media = await attachEventMedia(events, alertsByEvent, inferencesByEvent, 2, "http://localhost:3000");

    expect(media.get("ev1")?.images.map(i => i.type)).toEqual([EventImageSourceType.Alert, EventImageSourceType.Inference]);
    expect(media.get("ev1")?.totalImages).toBe(3);
    expect(media.has("ev2")).toBe(false);
  });

  test("carries objectDetections through from inference media rows", async () => {
    const events = [{ id: "ev1", trackId: "t1" }];
    const detections = [{ inferenceClass: "person", inferenceProbability: 0.9, x0: 0, y0: 0, x1: 1, y1: 1 }];
    const alertsByEvent = new Map<string, AlertMediaRow[]>();
    const inferencesByEvent = new Map([["ev1", [inferenceMedia("ev1", "i1", { objectDetections: detections })]]]);

    const media = await attachEventMedia(events, alertsByEvent, inferencesByEvent, 2, "http://localhost:3000");

    expect(media.get("ev1")?.images[0]?.objectDetections).toEqual(detections);
  });
});

describe("timescale cursor round-trip", () => {
  test("encodes the event id and decodes back through TimescaleCursorSchema", () => {
    const id = uuidv7UpperBound(1_700_000_000_000);
    const encoded = buildQueryCursor({ id });
    expect(typeof encoded).toBe("string");
    const decoded = zQueryCursor(TimescaleCursorSchema).parse(encoded);
    expect(decoded?.id).toBe(id);
  });

  test("rejects a non-uuidv7 cursor by decoding to undefined", () => {
    const encoded = buildQueryCursor({ id: "not-a-uuid" });
    const decoded = zQueryCursor(TimescaleCursorSchema).parse(encoded);
    expect(decoded).toBeUndefined();
  });
});
