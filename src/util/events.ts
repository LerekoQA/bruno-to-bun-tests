import { getAlertById, searchAlertTrackIds } from "../elastic/alert";
import { searchEvents, searchEventsByTrackIds, searchMatchingEventsByTrackIds } from "../elastic/event";
import { getInferenceById } from "../elastic/inference";
import { buildCommonFilters, cursorAfterWalking, type FlaggedSearchAfterCursor, searchFlaggedByTrackIdSorted } from "../elastic/queries";
import type { ModelId } from "../models/common/modelId";
import type { AlertType } from "../models/elastic/alert";
import { type EventListItem, EventType, ReviewStatus } from "../models/elastic/event";
import { type EventImageSource, EventImageSourceType, type ResolvedImageUrl } from "../models/events/share";
import { getAlertImageUrl, getSecondaryAlertImageUrl } from "../s3";
import { ForbiddenError, NotFoundError } from "./errors";
import { buildInferenceImageUrl } from "./inferenceImageToken";

export type EventListBaseFilters = {
  siteIds?: ModelId[];
  sensorIds?: ModelId[];
  alertConfigTypes?: string[];
  startTime: number;
  endTime: number;
  alert?: boolean;
  reviewStatus?: ReviewStatus;
};

export type EventListCursor = {
  created?: number;
  trackId?: string;
  offset?: number;
  alertsAfter?: { created: number; trackId: string };
  inferencesAfter?: { created: number; trackId: string };
};

export type EventsFetchResult = Promise<{
  events: EventListItem[];
  totalEvents: number;
  nextCursor: Record<string, unknown> | undefined;
}>;

async function fetchEventsThroughAlerts(
  orgId: ModelId,
  filter: EventListBaseFilters & { suppressFlag?: boolean; alertType?: AlertType; improveAccuracyFlag?: boolean },
  pagination: { cursor?: EventListCursor; limit: number },
): EventsFetchResult {
  const alertCursor = pagination.cursor?.offset !== undefined ? { offset: pagination.cursor.offset } : undefined;
  const result = await searchAlertTrackIds(orgId, filter, { cursor: alertCursor, limit: pagination.limit });
  const events = await searchEventsByTrackIds(result.trackIds, { startTime: filter.startTime, endTime: filter.endTime });
  return { events, totalEvents: result.totalEvents, nextCursor: result.nextCursor };
}

function toFlaggedCursor(cursor: EventListCursor | undefined): FlaggedSearchAfterCursor | undefined {
  if (!cursor?.alertsAfter && !cursor?.inferencesAfter) {
    return undefined;
  }
  return {
    ...(cursor.alertsAfter && { alerts: cursor.alertsAfter }),
    ...(cursor.inferencesAfter && { inferences: cursor.inferencesAfter }),
  };
}

function toEventListCursor(cursor: FlaggedSearchAfterCursor | undefined): EventListCursor | undefined {
  if (!cursor) {
    return undefined;
  }
  return {
    ...(cursor.alerts && { alertsAfter: cursor.alerts }),
    ...(cursor.inferences && { inferencesAfter: cursor.inferences }),
  };
}

/**
 * Flagged without alertConfigTypes: two parallel sorted-per-index top-K searches using
 * `search_after` for drift-proof pagination, merged and deduped by track_id in code. Each
 * per-index search leverages the `created desc` sort index for early termination — much
 * faster than a composite agg that must scan every matching doc.
 */
async function fetchFlaggedEventsSorted(
  orgId: ModelId,
  filter: EventListBaseFilters,
  pagination: { cursor?: EventListCursor; limit: number },
): EventsFetchResult {
  const must = buildCommonFilters(orgId, filter);
  must.push({ term: { improve_accuracy_flag: true } });

  const result = await searchFlaggedByTrackIdSorted(
    process.env.DA_ALERTS_ALIAS,
    process.env.DA_INFERENCES_ALIAS,
    { bool: { must } },
    { cursor: toFlaggedCursor(pagination.cursor), limit: pagination.limit },
  );

  const trackIds = result.items.map(item => item.trackId);
  const events = await searchEventsByTrackIds(trackIds, { startTime: filter.startTime, endTime: filter.endTime });
  return { events, totalEvents: result.totalEvents, nextCursor: toEventListCursor(result.nextCursor) };
}

const FLAGGED_INITIAL_BATCH_MULTIPLIER = 5;
const FLAGGED_MAX_BATCH_SIZE = 10_000;
const FLAGGED_OUTER_ITERS = 10;

/**
 * Flagged with alertConfigTypes: flagged-first. Fetches flagged trackIds from alerts+inferences
 * (sorted by created desc), then intersects with events matching alertConfigTypes. Inverts the
 * old events-first loop, which scanned huge batches of events to find the rare flagged ones when
 * alertConfigTypes matched broadly (e.g. AlertZones) — timing out in practice.
 *
 * Per iteration: 1 flagged query + 1 events-index intersection that returns full event
 * records (so no extra `searchEventsByTrackIds` is needed at the end).
 */
async function fetchFlaggedEventsWithAlertConfig(
  orgId: ModelId,
  filter: EventListBaseFilters,
  pagination: { cursor?: EventListCursor; limit: number },
): EventsFetchResult {
  const { limit, cursor } = pagination;
  // alerts/inferences don't map `alert_config_types` — strip before buildCommonFilters.
  const { alertConfigTypes: _alertConfigTypes, ...filterForFlagged } = filter;
  const flaggedMust = buildCommonFilters(orgId, filterForFlagged);
  flaggedMust.push({ term: { improve_accuracy_flag: true } });

  let flaggedCursor = toFlaggedCursor(cursor);
  const collected: EventListItem[] = [];
  // Cross-iteration dedup for the rare multi-flagged-doc-per-track case.
  const seen = new Set<string>();
  let flaggedBatch = limit * FLAGGED_INITIAL_BATCH_MULTIPLIER;
  let flaggedExhausted = false;

  for (let iter = 0; iter < FLAGGED_OUTER_ITERS; iter++) {
    if (collected.length >= limit || flaggedExhausted) {
      break;
    }

    const flagResult = await searchFlaggedByTrackIdSorted(
      process.env.DA_ALERTS_ALIAS,
      process.env.DA_INFERENCES_ALIAS,
      { bool: { must: flaggedMust } },
      { cursor: flaggedCursor, limit: flaggedBatch, skipTotal: true },
    );

    if (flagResult.items.length) {
      const trackIds = flagResult.items.map(item => item.trackId);
      const matchingEvents = await searchMatchingEventsByTrackIds(orgId, filter, trackIds);

      // Stop at the fill point and snapshot the cursor there; flagResult.nextCursor
      // points past the batch and would skip unconsumed matches.
      let walkedUpTo = 0;
      for (const item of flagResult.items) {
        walkedUpTo++;
        if (seen.has(item.trackId)) {
          continue;
        }
        const event = matchingEvents.get(item.trackId);
        if (event) {
          seen.add(item.trackId);
          collected.push(event);
          if (collected.length >= limit) {
            break;
          }
        }
      }

      if (collected.length >= limit && walkedUpTo < flagResult.items.length) {
        flaggedCursor = cursorAfterWalking(flaggedCursor, flagResult.items.slice(0, walkedUpTo));
        flaggedExhausted = false;
        break;
      }
    }

    flaggedCursor = flagResult.nextCursor;
    flaggedExhausted = !flagResult.nextCursor;

    if (collected.length < limit) {
      flaggedBatch = Math.min(flaggedBatch * 2, FLAGGED_MAX_BATCH_SIZE);
    }
  }

  // Walk order is flagged.created; UI expects events.created.
  collected.sort((a, b) => b.created - a.created || (a.trackId < b.trackId ? -1 : a.trackId > b.trackId ? 1 : 0));

  // Under-limit case still needs a cursor so the user can resume past the iteration cap.
  const nextCursor = !flaggedExhausted ? toEventListCursor(flaggedCursor) : undefined;

  return { events: collected, totalEvents: 0, nextCursor };
}

export async function fetchFlaggedEvents(
  orgId: ModelId,
  filter: EventListBaseFilters,
  pagination: { cursor?: EventListCursor; limit: number },
): EventsFetchResult {
  if (filter.alertConfigTypes?.length) {
    return fetchFlaggedEventsWithAlertConfig(orgId, filter, pagination);
  }
  return fetchFlaggedEventsSorted(orgId, filter, pagination);
}

export async function fetchEventsDirect(
  orgId: ModelId,
  eventType: Exclude<EventType, EventType.Silenced | EventType.Unsilenced | EventType.Flagged | EventType.Escalated>,
  filter: EventListBaseFilters,
  pagination: { cursor?: EventListCursor; limit: number },
): EventsFetchResult {
  const eventCursor =
    pagination.cursor?.created && pagination.cursor?.trackId
      ? { created: pagination.cursor.created, trackId: pagination.cursor.trackId }
      : undefined;

  const alertFilter = eventType === EventType.Filtered ? false : eventType === EventType.Alerted ? true : undefined;

  const result = await searchEvents(orgId, { ...filter, alert: alertFilter }, { cursor: eventCursor, limit: pagination.limit });
  return { events: result.events, totalEvents: result.totalEvents, nextCursor: result.nextCursor };
}

export async function fetchEvents(
  orgId: ModelId,
  params: {
    eventType?: EventType;
    filters: EventListBaseFilters;
    pagination: { cursor?: EventListCursor; limit: number };
    alertType?: AlertType;
  },
): EventsFetchResult {
  const { eventType, filters, pagination, alertType } = params;

  if (eventType === EventType.Silenced || eventType === EventType.Unsilenced) {
    return fetchEventsThroughAlerts(orgId, { ...filters, suppressFlag: eventType === EventType.Silenced, alertType }, pagination);
  }

  if (eventType === EventType.Escalated) {
    return fetchEventsThroughAlerts(orgId, { ...filters, reviewStatus: ReviewStatus.Escalated, alertType }, pagination);
  }

  if (eventType === EventType.Flagged && alertType) {
    return fetchEventsThroughAlerts(orgId, { ...filters, improveAccuracyFlag: true, alertType }, pagination);
  }

  if (alertType) {
    return fetchEventsThroughAlerts(orgId, { ...filters, alertType }, pagination);
  }

  if (eventType === EventType.Flagged) {
    return fetchFlaggedEvents(orgId, filters, pagination);
  }

  return fetchEventsDirect(orgId, eventType ?? EventType.All, filters, pagination);
}

export async function resolveEventImageUrl(eventTrackId: string, imageSource: EventImageSource): Promise<ResolvedImageUrl> {
  if (imageSource.imageSource === EventImageSourceType.Inference) {
    const inference = await getInferenceById(imageSource.inferenceId);

    if (!inference) {
      throw new NotFoundError("Inference not found");
    }

    if (inference.trackId !== eventTrackId) {
      throw new ForbiddenError("Inference does not belong to this event");
    }

    const url = await buildInferenceImageUrl(
      inference.trackId,
      inference.vfFilename,
      inference.startByte,
      inference.endByte,
      inference.s3Bucket,
      inference.s3Url,
      inference.filePath,
    );
    return { url };
  }

  const alert = await getAlertById(imageSource.alertId);

  if (!alert) {
    throw new NotFoundError("Alert not found");
  }

  if (alert.trackId !== eventTrackId) {
    throw new ForbiddenError("Alert does not belong to this event");
  }

  return {
    url: getAlertImageUrl(alert.filePath, alert.vaFilename, alert.s3Bucket),
    urlSecondary: alert.s3BucketSecondary
      ? (getSecondaryAlertImageUrl(alert.filePath, alert.vaFilename, alert.s3BucketSecondary) ?? undefined)
      : undefined,
  };
}
