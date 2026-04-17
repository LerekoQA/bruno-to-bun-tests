import type { ModelId } from "../models/common/modelId";
import { type EventListItem, EventType, ReviewStatus } from "../models/elastic/event";
import type { AlertType } from "../models/elastic/alert";

import { getAlertById, searchAlertTrackIds } from "../elastic/alert";
import { searchEvents, searchEventsByTrackIds } from "../elastic/event";
import { buildCommonFilters, getFlaggedTrackIds, searchFlaggedByTrackId } from "../elastic/queries";
import { getInferenceById } from "../elastic/inference";
import { getAlertImageUrl } from "../s3";
import { buildInferenceImageUrl } from "./inferenceImageToken";
import { ForbiddenError, NotFoundError } from "./errors";
import { type EventImageSource, EventImageSourceType } from "../models/events/share";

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

/**
 * Flagged without alertConfigTypes: composite agg across alerts+inferences — 1-2 ES queries, most efficient.
 */
async function fetchFlaggedEventsByComposite(
  orgId: ModelId,
  filter: EventListBaseFilters,
  pagination: { cursor?: EventListCursor; limit: number },
): EventsFetchResult {
  const flaggedCursor = pagination.cursor?.trackId ? { afterKey: { track_id: pagination.cursor.trackId } } : undefined;
  const must = buildCommonFilters(orgId, filter);
  must.push({ term: { improve_accuracy_flag: true } });

  const result = await searchFlaggedByTrackId(
    process.env.DA_ALERTS_ALIAS,
    process.env.DA_INFERENCES_ALIAS,
    { bool: { must } },
    { cursor: flaggedCursor, limit: pagination.limit },
  );

  const events = await searchEventsByTrackIds(result.trackIds, { startTime: filter.startTime, endTime: filter.endTime });
  const nextCursor = result.nextCursor ? { trackId: result.nextCursor.afterKey.track_id } : undefined;
  return { events, totalEvents: result.totalEvents, nextCursor };
}

// Oversize batch to minimise loop iterations when flagged events are sparse.
const FLAGGED_INITIAL_BATCH_MULTIPLIER = 5;
const FLAGGED_MAX_BATCH_SIZE = 10_000;

/**
 * Flagged with alertConfigTypes: events-first with oversized batch + lightweight flag check.
 * alertConfigTypes is applied at the events query level; flagged check is a single multi-index
 * terms query returning only track_ids — no document parsing.
 * 2 ES queries per iteration; typically 1 iteration due to the oversized batch.
 */
async function fetchFlaggedEventsWithAlertConfig(
  orgId: ModelId,
  filter: EventListBaseFilters,
  pagination: { cursor?: EventListCursor; limit: number },
): EventsFetchResult {
  const { limit, cursor } = pagination;
  let batchSize = limit * FLAGGED_INITIAL_BATCH_MULTIPLIER;

  const events: EventListItem[] = [];
  let searchCursor = cursor?.created && cursor?.trackId ? { created: cursor.created, trackId: cursor.trackId } : undefined;
  let totalEvents: number | undefined;

  while (events.length < limit) {
    const result = await searchEvents(orgId, filter, { cursor: searchCursor, limit: batchSize });
    if (totalEvents === undefined) {
      totalEvents = result.totalEvents;
    }

    if (!result.events.length) {
      break;
    }

    const flagged = await getFlaggedTrackIds(
      process.env.DA_ALERTS_ALIAS,
      process.env.DA_INFERENCES_ALIAS,
      result.events.map(ev => ev.trackId),
    );

    for (const event of result.events) {
      if (events.length >= limit) {
        break;
      }

      if (flagged.has(event.trackId)) {
        events.push(event);
      }
    }

    // No more events in ES — stop regardless of how many we've accumulated
    if (!result.nextCursor) {
      break;
    }
    // Grow batch size exponentially if page still isn't full, to reduce iterations for sparse data
    if (events.length < limit) {
      batchSize = Math.min(batchSize * 2, FLAGGED_MAX_BATCH_SIZE);
    }
    searchCursor = result.nextCursor;
  }

  const lastEvent = events[events.length - 1];
  const hasMore = events.length >= limit;
  const nextCursor = hasMore && lastEvent ? { created: lastEvent.created, trackId: lastEvent.trackId } : undefined;
  return { events, totalEvents: 0, nextCursor };
}

export async function fetchFlaggedEvents(
  orgId: ModelId,
  filter: EventListBaseFilters,
  pagination: { cursor?: EventListCursor; limit: number },
): EventsFetchResult {
  if (filter.alertConfigTypes?.length) {
    return fetchFlaggedEventsWithAlertConfig(orgId, filter, pagination);
  }
  return fetchFlaggedEventsByComposite(orgId, filter, pagination);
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

export async function resolveEventImageUrl(eventTrackId: string, imageSource: EventImageSource): Promise<string> {
  if (imageSource.imageSource === EventImageSourceType.Inference) {
    const inference = await getInferenceById(imageSource.inferenceId);

    if (!inference) {
      throw new NotFoundError("Inference not found");
    }

    if (inference.trackId !== eventTrackId) {
      throw new ForbiddenError("Inference does not belong to this event");
    }

    return buildInferenceImageUrl(
      inference.trackId,
      inference.vfFilename,
      inference.startByte,
      inference.endByte,
      inference.s3Bucket,
      inference.s3Url,
      inference.filePath,
    );
  }

  const alert = await getAlertById(imageSource.alertId);

  if (!alert) {
    throw new NotFoundError("Alert not found");
  }

  if (alert.trackId !== eventTrackId) {
    throw new ForbiddenError("Alert does not belong to this event");
  }

  return getAlertImageUrl(alert.filePath, alert.vaFilename, alert.s3Bucket);
}
