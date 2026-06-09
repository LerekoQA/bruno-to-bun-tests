import { describe, expect, test } from "bun:test";

import type { AlertListRow } from "../db/queries/timescale/event";
import type { EventRow } from "../db/schemas/timescale/event";
import { AlertType } from "../models/elastic/alert";
import { EventType } from "../models/elastic/event";
import { isBasicTimescaleQuery, mapAlertRowToListItem, mapEventRowToListItem } from "../util/timescaleEvents";
import { uuidv7UpperBound } from "../util/uuidv7";
import { buildQueryCursor, zQueryCursor } from "../util/zodHelpers";
import { TimescaleCursorSchema } from "../models/common/modelId";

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

describe("isBasicTimescaleQuery", () => {
  test("true for all/filtered/alerted with no alert filters", () => {
    expect(isBasicTimescaleQuery({})).toBe(true);
    expect(isBasicTimescaleQuery({ eventType: EventType.All })).toBe(true);
    expect(isBasicTimescaleQuery({ eventType: EventType.Filtered })).toBe(true);
    expect(isBasicTimescaleQuery({ eventType: EventType.Alerted })).toBe(true);
  });

  test("false for alertType, alertConfigTypes, or flag/review event types", () => {
    expect(isBasicTimescaleQuery({ alertType: AlertType.Analytics })).toBe(false);
    expect(isBasicTimescaleQuery({ alertConfigTypes: ["zones"] })).toBe(false);
    expect(isBasicTimescaleQuery({ eventType: EventType.Flagged })).toBe(false);
    expect(isBasicTimescaleQuery({ eventType: EventType.Silenced })).toBe(false);
    expect(isBasicTimescaleQuery({ eventType: EventType.Unsilenced })).toBe(false);
    expect(isBasicTimescaleQuery({ eventType: EventType.Escalated })).toBe(false);
  });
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
});

describe("mapAlertRowToListItem", () => {
  const alertRow = (over: Partial<AlertListRow> = {}): AlertListRow => ({
    eventId: "e",
    id: "a-id",
    classLabel: "person",
    message: "msg",
    shortMessage: "short",
    alertType: "analytics",
    priorityLevel: 2,
    priorityReason: "reason",
    ...over,
  });

  test("fills trackId from the event and maps fields", () => {
    const item = mapAlertRowToListItem(alertRow(), "track-123");
    expect(item.trackId).toBe("track-123");
    expect(item.id).toBe("a-id");
    expect(item.alertType).toBe("analytics");
    expect(item.classLabel).toBe("person");
    expect(item.priorityLevel).toBe(2);
  });

  test("defaults alertType to empty string and drops null optionals", () => {
    const item = mapAlertRowToListItem(alertRow({ alertType: null, classLabel: null, priorityLevel: null }), "t");
    expect(item.alertType).toBe("");
    expect(item.classLabel).toBeUndefined();
    expect(item.priorityLevel).toBeUndefined();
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
