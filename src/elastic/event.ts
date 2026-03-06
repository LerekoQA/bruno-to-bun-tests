import type { estypes } from "@elastic/elasticsearch";
import { z } from "zod";

import { ROOT_ORG_ID } from "../guards/shared";
import type { ModelId } from "../models/common/modelId";
import { DeepAlertEventSchema, type EventListItem, EventListItemSchema } from "../models/elastic/event";
import { convertCase } from "../util/cases";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";

export type EventPaginationCursor = { created: number; trackId: string };

export async function searchEventsByTrackIds(trackIds: string[]): Promise<EventListItem[]> {
  if (!trackIds.length) {
    return [];
  }

  const res = await elasticClient.search({
    index: process.env.DA_EVENTS_ALIAS,
    query: { terms: { track_id: trackIds } },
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
  const conditions: estypes.QueryDslQueryContainer[] = [];

  // No need to filter on org tree if we're searching for events from the root org
  if (orgId && orgId !== ROOT_ORG_ID) {
    conditions.push({ term: { org_tree: orgId } });
  }

  if (filter.siteIds?.length) {
    conditions.push({ terms: { site_id: filter.siteIds } });
  }
  if (filter.sensorIds?.length) {
    conditions.push({ terms: { sensor_id: filter.sensorIds } });
  }
  if (filter.alertConfigTypes?.length) {
    conditions.push({ terms: { alert_config_types: filter.alertConfigTypes } });
  }
  if (filter.alert !== undefined) {
    conditions.push({ term: { alert: filter.alert } });
  }

  if (filter.startTime || filter.endTime) {
    const filterTerm = { range: { created: {} as { gte?: number; lte?: number } } };
    if (filter.startTime) {
      filterTerm.range.created.gte = filter.startTime;
    }
    if (filter.endTime) {
      filterTerm.range.created.lte = filter.endTime;
    }
    conditions.push(filterTerm);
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

  const events = z.array(EventListItemSchema).parse(res.hits.hits.map(hit => convertCase(hit._source)));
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

  const events = z.array(DeepAlertEventSchema).parse(res.hits.hits.map(hit => convertCase(hit._source)));
  return events?.[0];
}
