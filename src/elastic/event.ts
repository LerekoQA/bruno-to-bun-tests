import { z } from "zod";

import type { ModelId } from "../models/common/modelId";
import { DeepAlertEventSchema, type EventListItem, EventListItemSchema } from "../models/elastic/event";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";
import { mapElasticHits } from "./util";
import { buildCommonFilters, buildCreatedRangeFilter } from "./queries";
import { convertCase } from "../util/cases";

export type EventPaginationCursor = { created: number; trackId: string };

export async function searchEventsByTrackIds(
  trackIds: string[],
  filter?: { startTime?: number; endTime?: number },
): Promise<EventListItem[]> {
  if (!trackIds.length) {
    return [];
  }

  const createdRangeFilter = filter ? buildCreatedRangeFilter(filter) : undefined;
  const query = createdRangeFilter
    ? { bool: { must: [{ terms: { track_id: trackIds } }, createdRangeFilter] } }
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

export async function searchEvents(
  orgId: ModelId,
  filter: { siteIds?: ModelId[]; sensorIds?: ModelId[]; alertConfigTypes?: string[]; startTime: number; endTime: number; alert?: boolean },
  pagination: {
    cursor?: EventPaginationCursor;
    limit: number;
  },
): Promise<{ events: EventListItem[]; totalEvents: number; timeTakenMs: number; nextCursor: EventPaginationCursor | undefined }> {
  const conditions = buildCommonFilters(orgId, filter);

  if (filter.alertConfigTypes?.length) {
    conditions.push({ terms: { alert_config_types: filter.alertConfigTypes } });
  }
  if (filter.alert !== undefined) {
    conditions.push({ term: { alert: filter.alert } });
  }

  const res = await elasticClient.search({
    index: process.env.DA_EVENTS_ALIAS,
    query: { bool: { must: conditions } },
    search_after: pagination.cursor ? [pagination.cursor.created, pagination.cursor.trackId] : undefined,
    sort: [{ created: "desc" }, { track_id: "asc" }],
    size: pagination.limit + 1, // +1 to check if there are more events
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
