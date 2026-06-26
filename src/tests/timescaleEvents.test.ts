import { describe, expect, test } from "bun:test";

import type { AlertListRow } from "../db/queries/timescale/event";
import type { EventRow } from "../db/schemas/timescale/event";
import { TimescaleCursorSchema } from "../models/common/modelId";
import { mapAlertRowToListItem, mapEventRowToListItem } from "../util/timescaleEvents";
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
