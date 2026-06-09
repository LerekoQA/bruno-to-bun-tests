import { getSubOrgs } from "../db/queries/org";
import { getSensorNamesByIds } from "../db/queries/sensors";
import { getSiteNamesByIds } from "../db/queries/sites";
import { type AlertListRow, getAlertsByEventIds, listBasicEvents } from "../db/queries/timescale/event";
import type { EventRow } from "../db/schemas/timescale/event";
import { ROOT_ORG_ID } from "../guards/shared";
import type { ModelId } from "../models/common/modelId";
import type { AlertListItem, AlertType } from "../models/elastic/alert";
import { type EventListItem, EventType } from "../models/elastic/event";
import type { EventListBaseFilters, EventsFetchResult } from "./events";
import { uuidv7ToMs } from "./uuidv7";

const UNSUPPORTED_TIMESCALE_EVENT_TYPES = new Set<EventType>([
  EventType.Flagged,
  EventType.Silenced,
  EventType.Unsilenced,
  EventType.Escalated,
]);

// True when the query needs only entity + time filters (no alert/flag/review filtering), i.e.
// it can be served from the Timescale `event` table alone.
export function isBasicTimescaleQuery(query: { eventType?: EventType; alertType?: AlertType; alertConfigTypes?: string[] }): boolean {
  if (query.alertType) {
    return false;
  }
  if (query.alertConfigTypes?.length) {
    return false;
  }
  return !(query.eventType && UNSUPPORTED_TIMESCALE_EVENT_TYPES.has(query.eventType));
}

// Timescale `event` row → denormalized EventListItem. `created` comes from the UUIDv7 id;
// site/sensor display fields are resolved from pre-fetched main-DB maps with safe fallbacks.
export function mapEventRowToListItem(
  row: EventRow,
  siteNames: Map<number, string>,
  sensorInfo: Map<number, { sensorIdStr: string; humanName: string }>,
): EventListItem {
  const sensor = sensorInfo.get(row.sensorId);
  return {
    trackId: row.trackId,
    alert: row.alert,
    siteId: row.siteId,
    orgId: row.orgId,
    siteName: siteNames.get(row.siteId) ?? "",
    sensorId: row.sensorId,
    sensorIdStr: sensor?.sensorIdStr ?? String(row.sensorId),
    sensorHumanName: sensor?.humanName ?? "",
    sensorEvent: row.sensorEvent.getTime(),
    created: uuidv7ToMs(row.id),
  };
}

// Timescale `alert` row → AlertListItem. The alert table has no track_id, so it's supplied from
// the parent event.
export function mapAlertRowToListItem(row: AlertListRow, trackId: string): AlertListItem {
  return {
    id: row.id,
    trackId,
    alertType: row.alertType ?? "",
    classLabel: row.classLabel ?? undefined,
    message: row.message ?? undefined,
    shortMessage: row.shortMessage ?? undefined,
    priorityLevel: row.priorityLevel ?? undefined,
    priorityReason: row.priorityReason ?? undefined,
  };
}

// Include orgId explicitly so the filter is correct regardless of whether getSubOrgs returns self.
function resolveOrgIds(orgId: ModelId, subOrgs: { id: ModelId }[]): ModelId[] {
  return [...new Set([orgId, ...subOrgs.map(o => o.id)])];
}

// Like EventsFetchResult, plus a flag telling the client the count was capped (render "N+").
type TimescaleEventsResult = Awaited<EventsFetchResult> & { totalEventsCapped: boolean };

// Basic event list served from Timescale: entity + time filters, UUIDv7-id cursor, alerts read
// from the Timescale `alert` table. Site/sensor names are batch-enriched from the main DB.
export async function fetchEventsFromTimescale(
  orgId: ModelId,
  params: { filters: EventListBaseFilters; eventType?: EventType; cursorId?: string; limit: number },
): Promise<TimescaleEventsResult> {
  const { filters, eventType, cursorId, limit } = params;
  const alert = eventType === EventType.Filtered ? false : eventType === EventType.Alerted ? true : undefined;

  const orgIds = orgId === ROOT_ORG_ID ? undefined : resolveOrgIds(orgId, await getSubOrgs(orgId));

  const { rows, totalEvents, totalEventsCapped, nextCursorId } = await listBasicEvents({
    orgIds,
    siteIds: filters.siteIds,
    sensorIds: filters.sensorIds,
    alert,
    startTime: filters.startTime,
    endTime: filters.endTime,
    cursorId,
    limit,
  });

  const nextCursor = nextCursorId ? { id: nextCursorId } : undefined;
  if (!rows.length) {
    return { events: [], totalEvents, totalEventsCapped, nextCursor };
  }

  // All three lookups depend only on `rows`, so fire them together: sites/sensors hit the main
  // DB, alerts hit Timescale. rows are id-desc, so rows[0] is the newest and the last the oldest.
  const siteIds = [...new Set(rows.map(r => r.siteId))];
  const sensorIds = [...new Set(rows.map(r => r.sensorId))];
  const alertEventIds = rows.filter(r => r.alert).map(r => r.id);
  const newest = rows[0];
  const oldest = rows[rows.length - 1];
  const [siteRows, sensorRows, alertsByEvent] = await Promise.all([
    getSiteNamesByIds(siteIds, true),
    getSensorNamesByIds(sensorIds, true),
    alertEventIds.length && newest && oldest
      ? getAlertsByEventIds(alertEventIds, { minId: oldest.id, maxId: newest.id })
      : new Map<string, AlertListRow[]>(),
  ]);

  const siteNames = new Map(siteRows.map(s => [s.id, s.name]));
  const sensorInfo = new Map(sensorRows.map(s => [s.id, { sensorIdStr: s.sensorIdStr, humanName: s.humanName }]));

  const events = rows.map(row => {
    const item = mapEventRowToListItem(row, siteNames, sensorInfo);
    const alertRows = alertsByEvent.get(row.id);
    if (alertRows?.length) {
      item.alerts = alertRows.map(a => mapAlertRowToListItem(a, row.trackId));
    }
    return item;
  });

  return { events, totalEvents, totalEventsCapped, nextCursor };
}
