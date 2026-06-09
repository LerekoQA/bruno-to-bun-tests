import { and, between, count, desc, eq, inArray, lt, type SQL, sql } from "drizzle-orm";

import type { ModelId } from "../../../models/common/modelId";
import { uuidv7LowerBound, uuidv7ToMs, uuidv7UpperBound } from "../../../util/uuidv7";
import { alert } from "../../schemas/timescale/alert";
import { type EventRow, event } from "../../schemas/timescale/event";
import { timescale } from "../../timescale";

export type ListBasicEventsParams = {
  orgIds?: ModelId[];
  siteIds?: ModelId[];
  sensorIds?: ModelId[];
  alert?: boolean;
  startTime: number;
  endTime: number;
  cursorId?: string;
  limit: number;
};

// Alerts are written shortly after their event; this leeway widens the id-range chunk
// bound on the alert hypertable so a late-written alert in the next chunk is still found.
const ALERT_MATCH_LEEWAY_MS = 60_000;

// Upper bound on the event count. An exact count(*) over a wide window must visit every
// matching row (and decompress compressed chunks); capping lets the planner stop early.
export const COUNT_CAP = process.env.DA_TIMESCALE_EVENT_COUNT_CAP ? Number(process.env.DA_TIMESCALE_EVENT_COUNT_CAP) : 1000;

export type AlertListRow = {
  eventId: string;
  id: string;
  classLabel: string | null;
  message: string | null;
  shortMessage: string | null;
  alertType: string | null;
  priorityLevel: number | null;
  priorityReason: string | null;
};

// Entity + time-window filter for the basic event list. Time window and cursor are expressed
// as UUIDv7 `id` bounds so TimescaleDB prunes chunks. Returns one extra row (limit + 1) to
// detect a next page.
export async function listBasicEvents(
  params: ListBasicEventsParams,
): Promise<{ rows: EventRow[]; totalEvents: number; totalEventsCapped: boolean; nextCursorId: string | undefined }> {
  const rangeConditions: SQL[] = [between(event.id, uuidv7LowerBound(params.startTime), uuidv7UpperBound(params.endTime))];
  if (params.orgIds) {
    rangeConditions.push(inArray(event.orgId, params.orgIds));
  }
  if (params.siteIds?.length) {
    rangeConditions.push(inArray(event.siteId, params.siteIds));
  }
  if (params.sensorIds?.length) {
    rangeConditions.push(inArray(event.sensorId, params.sensorIds));
  }
  if (params.alert !== undefined) {
    rangeConditions.push(eq(event.alert, params.alert));
  }

  // Cursor narrows the page query only — totalEvents counts the whole window.
  const pageConditions = params.cursorId ? [...rangeConditions, lt(event.id, params.cursorId)] : rangeConditions;

  // Count at most COUNT_CAP + 1 matching rows so a wide window can't trigger a full scan.
  // We have to use a `SELECT` here instead of `COUNT` so that we can apply the acual limit
  const cappedCount = timescale
    .select({ one: sql<number>`1` })
    .from(event)
    .where(and(...rangeConditions))
    .limit(COUNT_CAP + 1)
    .as("capped_count");

  const [rows, totalRows] = await Promise.all([
    timescale
      .select()
      .from(event)
      .where(and(...pageConditions))
      .orderBy(desc(event.id))
      .limit(params.limit + 1),
    timescale.select({ value: count() }).from(cappedCount),
  ]);

  // next cursor is just the last entry in the page
  let nextCursorId: string | undefined;
  if (rows.length > params.limit) {
    // remove the last entry before returing, since we searched for limit + 1
    rows.pop();
    nextCursorId = rows[rows.length - 1]?.id;
  }

  // count() ran with LIMIT COUNT_CAP + 1, so a value above COUNT_CAP means "more than COUNT_CAP".
  const rawCount = totalRows[0]?.value ?? rows.length;
  const totalEventsCapped = rawCount > COUNT_CAP;
  return { rows, totalEvents: totalEventsCapped ? COUNT_CAP : rawCount, totalEventsCapped, nextCursorId };
}

// Attached alerts for a page of events, keyed by `alert.event_id`. The id bounds (derived from
// the page's event-id span) prune the alert hypertable's chunks.
export async function getAlertsByEventIds(
  eventIds: string[],
  bounds: { minId: string; maxId: string },
): Promise<Map<string, AlertListRow[]>> {
  if (!eventIds.length) {
    return new Map<string, AlertListRow[]>();
  }

  const lower = uuidv7LowerBound(uuidv7ToMs(bounds.minId) - ALERT_MATCH_LEEWAY_MS);
  const upper = uuidv7UpperBound(uuidv7ToMs(bounds.maxId) + ALERT_MATCH_LEEWAY_MS);

  const rows = await timescale
    .select({
      eventId: alert.eventId,
      id: alert.id,
      classLabel: alert.classLabel,
      message: alert.message,
      shortMessage: alert.shortMessage,
      alertType: alert.alertType,
      priorityLevel: alert.priorityLevel,
      priorityReason: alert.priorityReason,
    })
    .from(alert)
    .where(and(between(alert.id, lower, upper), inArray(alert.eventId, eventIds)));

  return Map.groupBy(rows, row => row.eventId);
}
