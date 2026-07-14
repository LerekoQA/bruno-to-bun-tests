import { z } from "zod";

import type { ModelId } from "../models/common/modelId";
import { DeepAlertEventSchema, type EventListItem, EventListItemSchema } from "../models/elastic/event";
import { convertCase } from "../util/cases";
import type { EventListBaseFilters } from "../util/events";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";
import { buildCommonFilters } from "./queries";
import { mapElasticHits } from "./util";

export type EventPaginationCursor = { created: number; trackId: string };

export async function searchEventsByTrackIds(
  trackIds: string[],
  filter?: { startTime: number; endTime: number },
): Promise<EventListItem[]> {
  if (!trackIds.length) {
    return [];
  }

  const query = filter
    ? { bool: { must: [{ terms: { track_id: trackIds } }, { range: { created: { gte: filter.startTime, lte: filter.endTime } } }] } }
    : { terms: { track_id: trackIds } };

  const res = await elasticClient.search({
    index: process.env.DA_EVENTS_ALIAS,
    query,
    sort: [{ created: "desc" }, { track_id: "asc" }],
    size: trackIds.length,
    _source: getSchemaKeys(EventListItemSchema, true),
  });

  return z.array(EventListItemSchema).parse(res.hits.hits.map(hit => convertCase(hit._source)));
}

/**
 * trackId → event map for the subset of `trackIds` that match the events-index filter.
 * Full source in one shot — callers avoid a second events-index round trip.
 */
export async function searchMatchingEventsByTrackIds(
  orgId: ModelId,
  filter: EventListBaseFilters,
  trackIds: string[],
): Promise<Map<string, EventListItem>> {
  if (!trackIds.length) {
    return new Map();
  }
  const must = buildCommonFilters(orgId, filter);
  must.push({ terms: { track_id: trackIds } });

  const res = await elasticClient.search({
    index: process.env.DA_EVENTS_ALIAS,
    query: { bool: { must } },
    size: trackIds.length,
    _source: getSchemaKeys(EventListItemSchema, true),
  });

  const events = z.array(EventListItemSchema).parse(res.hits.hits.map(hit => convertCase(hit._source)));
  return new Map(events.map(event => [event.trackId, event]));
}

export async function searchEvents(
  orgId: ModelId,
  filter: EventListBaseFilters,
  pagination: { cursor?: EventPaginationCursor; limit: number },
): Promise<{ events: EventListItem[]; totalEvents: number; timeTakenMs: number; nextCursor: EventPaginationCursor | undefined }> {
  const conditions = buildCommonFilters(orgId, filter);

  const res = await elasticClient.search({
    index: process.env.DA_EVENTS_ALIAS,
    query: { bool: { must: conditions } },
    search_after: pagination.cursor ? [pagination.cursor.created, pagination.cursor.trackId] : undefined,
    sort: [{ created: "desc" }, { track_id: "asc" }],
    size: pagination.limit + 1, // +1 to check if there are more events
    track_total_hits: true,
    // Only fetch the keys needed, based on the schema
    _source: getSchemaKeys(EventListItemSchema, true),
  });

  let hasMore = false;
  let nextCursor: EventPaginationCursor | undefined;
  if (res.hits.hits.length > pagination.limit) {
    hasMore = true;
    // remove the extra event we pulled
    res.hits.hits.pop();
  }

  const events = z.array(EventListItemSchema).parse(mapElasticHits(res.hits.hits));
  const totalEvents = typeof res.hits.total === "number" ? res.hits.total : (res.hits.total?.value ?? events.length);
  if (hasMore) {
    const lastEvent = events[events.length - 1];
    if (lastEvent) {
      nextCursor = {
        created: lastEvent.created,
        trackId: lastEvent.trackId,
      };
    }
  }

  return { events, totalEvents, nextCursor, timeTakenMs: res.took };
}

export async function getEventById(trackId: string) {
  const res = await elasticClient.search({
    index: process.env.DA_EVENTS_ALIAS,
    query: { term: { track_id: trackId } },
    size: 1,
    _source: getSchemaKeys(DeepAlertEventSchema, true),
  });

  const events = z.array(DeepAlertEventSchema).parse(mapElasticHits(res.hits.hits));
  return events?.[0];
}
