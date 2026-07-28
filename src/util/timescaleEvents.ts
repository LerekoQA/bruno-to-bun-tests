import { getOrgNamesByIds, getSubOrgs } from "../db/queries/org";
import { getSensorNamesByIds } from "../db/queries/sensors";
import { getSiteNamesByIds } from "../db/queries/sites";
import { type AlertListRow, getAlertsByEventIds, listEvents } from "../db/queries/timescale/event";
import { getAlertMediaByEventIds, getInferenceMediaByEventIds } from "../db/queries/timescale/eventMedia";
import type { EventRow } from "../db/schemas/timescale/event";
import { ROOT_ORG_ID } from "../guards/shared";
import type { ModelId } from "../models/common/modelId";
import type { AlertListItem, AlertType } from "../models/elastic/alert";
import { type EventListItem, EventType } from "../models/elastic/event";
import type { EventMedia } from "../models/events/media";
import { type AlertMediaRow, buildEventMedia, type InferenceMediaRow, selectEventMedia } from "./eventMedia";
import type { EventListBaseFilters, EventsFetchResult } from "./events";
import { logger as baseLogger } from "./logger";
import { uuidv7ToMs } from "./uuidv7";

const logger = baseLogger.child({ label: "TIMESCALE-EVENTS" });

// Timescale `event` row → denormalized EventListItem. `created` comes from the UUIDv7 id;
// site/sensor display fields are resolved from pre-fetched main-DB maps with safe fallbacks.
export function mapEventRowToListItem(
  row: EventRow,
  siteNames: Map<number, string>,
  sensorInfo: Map<number, { sensorIdStr: string; humanName: string }>,
  orgNames: Map<number, string> = new Map(),
): EventListItem {
  const sensor = sensorInfo.get(row.sensorId);
  return {
    id: row.id,
    trackId: row.trackId,
    alert: row.alert,
    siteId: row.siteId,
    orgId: row.orgId,
    siteName: siteNames.get(row.siteId) ?? "",
    orgName: orgNames.get(row.orgId),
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
    reasonForFlag: row.reasonForFlag ?? undefined,
    improveAccuracyFlag: row.improveAccuracyFlag,
    improveAccuracyUsername: row.improveAccuracyUsername ?? undefined,
    improveAccuracyTimestamp: row.improveAccuracyTimestamp?.getTime() ?? undefined,
  };
}

// Assemble capped, URL-resolved media per event id. Exported for unit tests.
export async function attachEventMedia(
  events: { id: string; trackId: string }[],
  alertsByEvent: Map<string, AlertMediaRow[]>,
  inferencesByEvent: Map<string, InferenceMediaRow[]>,
  mediaLimit: number,
  origin: string,
): Promise<Map<string, EventMedia>> {
  const entries = await Promise.all(
    events.map(async ev => {
      const selection = selectEventMedia(alertsByEvent.get(ev.id) ?? [], inferencesByEvent.get(ev.id) ?? [], mediaLimit);
      if (!selection.totalImages) {
        return undefined;
      }
      return [ev.id, await buildEventMedia(selection, ev.trackId, origin)] as const;
    }),
  );
  return new Map(entries.filter((e): e is [string, EventMedia] => e !== undefined));
}

// Include orgId explicitly so the filter is correct regardless of whether getSubOrgs returns self.
function resolveOrgIds(orgId: ModelId, subOrgs: { id: ModelId }[]): ModelId[] {
  return [...new Set([orgId, ...subOrgs.map(o => o.id)])];
}

// Like EventsFetchResult, plus a flag telling the client the count was capped (render "N+").
type TimescaleEventsResult = Awaited<EventsFetchResult> & { totalEventsCapped: boolean };

// Event list served from Timescale: entity/time/alert/flag/review filters, UUIDv7-id cursor, alerts
// read from the Timescale `alert` table. Site/sensor names are batch-enriched from the main DB.
export async function fetchEventsFromTimescale(
  orgId: ModelId,
  params: {
    filters: EventListBaseFilters;
    eventType?: EventType;
    alertType?: AlertType;
    cursorId?: string;
    limit: number;
    includeMedia?: boolean;
    mediaLimit?: number;
    origin?: string;
  },
): Promise<TimescaleEventsResult> {
  const { filters, eventType, alertType, cursorId, limit, includeMedia, mediaLimit, origin } = params;
  const alert = eventType === EventType.Filtered ? false : eventType === EventType.Alerted ? true : undefined;
  const flagged = eventType === EventType.Flagged;
  const silenced = eventType === EventType.Silenced;
  const unsilenced = eventType === EventType.Unsilenced;
  const escalated = eventType === EventType.Escalated;

  const orgIds = orgId === ROOT_ORG_ID ? undefined : resolveOrgIds(orgId, await getSubOrgs(orgId));

  const { rows, totalEvents, totalEventsCapped, nextCursorId } = await listEvents({
    orgIds,
    siteIds: filters.siteIds,
    sensorIds: filters.sensorIds,
    alertConfigTypes: filters.alertConfigTypes,
    alertTypes: alertType ? [alertType] : undefined,
    flagged,
    silenced,
    unsilenced,
    escalated,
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

  // All four lookups depend only on `rows`, so fire them together: sites/sensors/orgs hit the main
  // DB, alerts hit Timescale. rows are id-desc, so rows[0] is the newest and the last the oldest.
  const siteIds = [...new Set(rows.map(r => r.siteId))];
  const sensorIds = [...new Set(rows.map(r => r.sensorId))];
  const eventOrgIds = [...new Set(rows.map(r => r.orgId))];
  const alertEventIds = rows.filter(r => r.alert).map(r => r.id);
  const newest = rows[0];
  const oldest = rows[rows.length - 1];
  const [siteRows, sensorRows, orgRows, alertsByEvent] = await Promise.all([
    getSiteNamesByIds(siteIds, true),
    getSensorNamesByIds(sensorIds, true),
    getOrgNamesByIds(eventOrgIds, true),
    alertEventIds.length && newest && oldest
      ? getAlertsByEventIds(alertEventIds, { minId: oldest.id, maxId: newest.id })
      : new Map<string, AlertListRow[]>(),
  ]);

  const siteNames = new Map(siteRows.map(s => [s.id, s.name]));
  const sensorInfo = new Map(sensorRows.map(s => [s.id, { sensorIdStr: s.sensorIdStr, humanName: s.humanName }]));
  const orgNames = new Map(orgRows.map(o => [o.id, o.name]));

  let mediaByEvent = new Map<string, EventMedia>();
  if (includeMedia && newest && oldest) {
    const eventIds = rows.map(r => r.id);
    try {
      const [alertMedia, inferenceMedia] = await Promise.all([
        getAlertMediaByEventIds(
          rows.filter(r => r.alert).map(r => r.id),
          { minId: oldest.id, maxId: newest.id },
        ),
        getInferenceMediaByEventIds(eventIds, { minId: oldest.id, maxId: newest.id }),
      ]);
      mediaByEvent = await attachEventMedia(rows, alertMedia, inferenceMedia, mediaLimit ?? 4, origin ?? "");
    } catch (err) {
      // Media is decorative: never fail the list because of it. Cards without media fall back
      // to the per-event detail fetch client-side.
      logger.warn(`event media expansion failed: ${err}`);
    }
  }

  const events = rows.map(row => {
    const item = mapEventRowToListItem(row, siteNames, sensorInfo, orgNames);
    const alertRows = alertsByEvent.get(row.id);
    if (alertRows?.length) {
      item.alerts = alertRows.map(a => mapAlertRowToListItem(a, row.trackId));
    }
    const media = mediaByEvent.get(row.id);
    if (media) {
      item.media = media;
    }
    return item;
  });

  return { events, totalEvents, totalEventsCapped, nextCursor };
}
