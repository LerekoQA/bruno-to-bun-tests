import type { estypes } from "@elastic/elasticsearch";
import z from "zod";

import { ROOT_ORG_ID } from "../guards/shared";
import type { ModelId } from "../models/common/modelId";
import { logger } from "../util/logger";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";
import { mapElasticHits } from "./util";
import type { EventListBaseFilters } from "../util/events";

export type OffsetCursor = { offset: number };
export type FlaggedCursor = { afterKey: Record<string, estypes.FieldValue> };

/**
 * Builds the common Elasticsearch filter conditions shared across events, alerts, and inferences:
 * org tree, site, sensor, and created date range.
 */
export function buildCommonFilters(orgId: ModelId, filter: EventListBaseFilters): estypes.QueryDslQueryContainer[] {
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
  if (filter.endTime || filter.startTime) {
    conditions.push({ range: { created: { gte: filter.startTime, lte: filter.endTime } } });
  }
  if (filter.reviewStatus) {
    conditions.push({ term: { review_status: filter.reviewStatus } });
  }
  if (filter.alertConfigTypes?.length) {
    conditions.push({ terms: { alert_config_types: filter.alertConfigTypes } });
  }
  if (filter.alert !== undefined) {
    conditions.push({ term: { alert: filter.alert } });
  }
  return conditions;
}

/**
 * Paginate through collapsed (deduplicated by track_id) documents in an index.
 * Uses `from + collapse` instead of `search_after + collapse` — the latter has
 * a known ES incompatibility that returns 0 hits on pages after the first.
 */
export async function searchCollapsedByTrackId(
  index: string,
  query: estypes.QueryDslQueryContainer,
  pagination: { cursor?: OffsetCursor; limit: number },
): Promise<{ trackIds: string[]; totalEvents: number; nextCursor: OffsetCursor | undefined; timeTakenMs: number }> {
  const from = pagination.cursor?.offset ?? 0;

  const [res, countRes] = await Promise.all([
    elasticClient.search({
      index,
      query,
      collapse: { field: "track_id" },
      sort: [{ created: "desc" }, { track_id: "asc" }],
      from,
      size: pagination.limit + 1,
      _source: ["track_id"],
    }),
    from === 0
      ? elasticClient.search({
          index,
          query,
          size: 0,
          aggs: { total_events: { cardinality: { field: "track_id", precision_threshold: 40000 } } },
        })
      : Promise.resolve(null),
  ]);

  const rawHits = res.hits.hits;
  const hasMore = rawHits.length > pagination.limit;
  if (hasMore) {
    rawHits.pop();
  }

  const trackIds = rawHits.map(hit => (hit._source as { track_id?: string } | null)?.track_id).filter((id): id is string => !!id);

  const totalEvents = (countRes?.aggregations?.total_events as { value: number } | undefined)?.value ?? trackIds.length;
  const nextCursor: OffsetCursor | undefined = hasMore ? { offset: from + pagination.limit } : undefined;

  return { trackIds, totalEvents, nextCursor, timeTakenMs: res.took };
}

/**
 * Given a set of track IDs, returns those that have at least one flagged (improve_accuracy_flag=true)
 * alert or inference. Single multi-index query — no document parsing, just track_id strings.
 */
export async function getFlaggedTrackIds(alertsIndex: string, inferencesIndex: string, trackIds: string[]): Promise<Set<string>> {
  if (!trackIds.length) {
    return new Set();
  }

  const res = await elasticClient.search({
    index: [alertsIndex, inferencesIndex],
    query: {
      bool: {
        must: [{ terms: { track_id: trackIds } }, { term: { improve_accuracy_flag: true } }],
      },
    },
    collapse: { field: "track_id" },
    size: trackIds.length,
    _source: ["track_id"],
  });

  const flagged = new Set<string>();
  for (const hit of res.hits.hits) {
    const trackId = (hit._source as { track_id?: string } | null)?.track_id;
    if (trackId) {
      flagged.add(trackId);
    }
  }
  return flagged;
}

/**
 * Search for flagged (improve_accuracy_flag=true) track IDs across both alerts and inferences indices
 * in a single query. Uses composite aggregation for cursor-based pagination and natural deduplication
 * — a track with both a flagged alert and flagged inference appears only once.
 */
export async function searchFlaggedByTrackId(
  alertsIndex: string,
  inferencesIndex: string,
  query: estypes.QueryDslQueryContainer,
  pagination: { cursor?: FlaggedCursor; limit: number },
): Promise<{ trackIds: string[]; totalEvents: number; nextCursor: FlaggedCursor | undefined; timeTakenMs: number }> {
  const [res, countRes] = await Promise.all([
    elasticClient.search({
      index: [alertsIndex, inferencesIndex],
      query,
      size: 0,
      aggs: {
        tracks: {
          composite: {
            size: pagination.limit,
            sources: [{ track_id: { terms: { field: "track_id" } } }],
            ...(pagination.cursor && { after: pagination.cursor.afterKey }),
          },
        },
      },
    }),
    !pagination.cursor
      ? elasticClient.search({
          index: [alertsIndex, inferencesIndex],
          query,
          size: 0,
          aggs: { total_tracks: { cardinality: { field: "track_id", precision_threshold: 40000 } } },
        })
      : Promise.resolve(null),
  ]);

  const tracksAgg = res.aggregations?.tracks as
    | { buckets: Array<{ key: { track_id: string } }>; after_key?: Record<string, estypes.FieldValue> }
    | undefined;

  const buckets = tracksAgg?.buckets ?? [];
  const trackIds = buckets.map(b => b.key.track_id).filter(Boolean);
  const totalEvents = (countRes?.aggregations?.total_tracks as { value: number } | undefined)?.value ?? trackIds.length;

  // composite agg signals more pages when it returns exactly `size` buckets
  const hasMore = buckets.length === pagination.limit;
  const nextCursor: FlaggedCursor | undefined = hasMore && tracksAgg?.after_key ? { afterKey: tracksAgg.after_key } : undefined;

  return { trackIds, totalEvents, nextCursor, timeTakenMs: res.took };
}

export type OffsetCursor = { offset: number };
export type FlaggedCursor = { afterKey: Record<string, estypes.FieldValue> };

/**
 * Builds the common Elasticsearch filter conditions shared across events, alerts, and inferences:
 * org tree, site, sensor, and created date range.
 */
export function buildCommonFilters(
  orgId: ModelId,
  filter: { siteIds?: ModelId[]; sensorIds?: ModelId[]; startTime?: number; endTime?: number },
): estypes.QueryDslQueryContainer[] {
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
  if (filter.endTime || filter.startTime) {
    conditions.push({ range: { created: { gte: filter.startTime, lte: filter.endTime } } });
  }
  return conditions;
}

/**
 * Paginate through collapsed (deduplicated by track_id) documents in an index.
 * Uses `from + collapse` instead of `search_after + collapse` — the latter has
 * a known ES incompatibility that returns 0 hits on pages after the first.
 */
export async function searchCollapsedByTrackId(
  index: string,
  query: estypes.QueryDslQueryContainer,
  pagination: { cursor?: OffsetCursor; limit: number },
): Promise<{ trackIds: string[]; totalEvents: number; nextCursor: OffsetCursor | undefined; timeTakenMs: number }> {
  const from = pagination.cursor?.offset ?? 0;

  const [res, countRes] = await Promise.all([
    elasticClient.search({
      index,
      query,
      collapse: { field: "track_id" },
      sort: [{ created: "desc" }, { track_id: "asc" }],
      from,
      size: pagination.limit + 1,
      _source: ["track_id"],
    }),
    from === 0
      ? elasticClient.search({
          index,
          query,
          size: 0,
          aggs: { total_events: { cardinality: { field: "track_id", precision_threshold: 40000 } } },
        })
      : Promise.resolve(null),
  ]);

  const rawHits = res.hits.hits;
  const hasMore = rawHits.length > pagination.limit;
  if (hasMore) {
    rawHits.pop();
  }

  const trackIds = rawHits.map(hit => (hit._source as { track_id?: string } | null)?.track_id).filter((id): id is string => !!id);

  const totalEvents = (countRes?.aggregations?.total_events as { value: number } | undefined)?.value ?? trackIds.length;
  const nextCursor: OffsetCursor | undefined = hasMore ? { offset: from + pagination.limit } : undefined;

  return { trackIds, totalEvents, nextCursor, timeTakenMs: res.took };
}

/**
 * Given a set of track IDs, returns those that have at least one flagged (improve_accuracy_flag=true)
 * alert or inference. Single multi-index query — no document parsing, just track_id strings.
 */
export async function getFlaggedTrackIds(alertsIndex: string, inferencesIndex: string, trackIds: string[]): Promise<Set<string>> {
  if (!trackIds.length) {
    return new Set();
  }

  const res = await elasticClient.search({
    index: [alertsIndex, inferencesIndex],
    query: {
      bool: {
        must: [{ terms: { track_id: trackIds } }, { term: { improve_accuracy_flag: true } }],
      },
    },
    collapse: { field: "track_id" },
    size: trackIds.length,
    _source: ["track_id"],
  });

  const flagged = new Set<string>();
  for (const hit of res.hits.hits) {
    const trackId = (hit._source as { track_id?: string } | null)?.track_id;
    if (trackId) {
      flagged.add(trackId);
    }
  }
  return flagged;
}

/**
 * Search for flagged (improve_accuracy_flag=true) track IDs across both alerts and inferences indices
 * in a single query. Uses composite aggregation for cursor-based pagination and natural deduplication
 * — a track with both a flagged alert and flagged inference appears only once.
 */
export async function searchFlaggedByTrackId(
  alertsIndex: string,
  inferencesIndex: string,
  query: estypes.QueryDslQueryContainer,
  pagination: { cursor?: FlaggedCursor; limit: number },
): Promise<{ trackIds: string[]; totalEvents: number; nextCursor: FlaggedCursor | undefined; timeTakenMs: number }> {
  const [res, countRes] = await Promise.all([
    elasticClient.search({
      index: [alertsIndex, inferencesIndex],
      query,
      size: 0,
      aggs: {
        tracks: {
          composite: {
            size: pagination.limit,
            sources: [{ track_id: { terms: { field: "track_id" } } }],
            ...(pagination.cursor && { after: pagination.cursor.afterKey }),
          },
        },
      },
    }),
    !pagination.cursor
      ? elasticClient.search({
          index: [alertsIndex, inferencesIndex],
          query,
          size: 0,
          aggs: { total_tracks: { cardinality: { field: "track_id", precision_threshold: 40000 } } },
        })
      : Promise.resolve(null),
  ]);

  const tracksAgg = res.aggregations?.tracks as
    | { buckets: Array<{ key: { track_id: string } }>; after_key?: Record<string, estypes.FieldValue> }
    | undefined;

  const buckets = tracksAgg?.buckets ?? [];
  const trackIds = buckets.map(b => b.key.track_id).filter(Boolean);
  const totalEvents = (countRes?.aggregations?.total_tracks as { value: number } | undefined)?.value ?? trackIds.length;

  // composite agg signals more pages when it returns exactly `size` buckets
  const hasMore = buckets.length === pagination.limit;
  const nextCursor: FlaggedCursor | undefined = hasMore && tracksAgg?.after_key ? { afterKey: tracksAgg.after_key } : undefined;

  return { trackIds, totalEvents, nextCursor, timeTakenMs: res.took };
}

type TrackIdDocSchemaType = z.ZodObject<z.ZodRawShape> & z.ZodType<{ trackId: string }>;
export type TrackIdDoc = { trackId: string; created: number };
/**
 * Search for documents in the given index associated with the given events by trackId.
 * @param index The index or alias to search in
 * @param schema The Zod schema of the documents being returned
 * @param events The list of events to search for documents associated with
 * @param limit The maximum number of documents to return
 * @param clockSkewLeeway The amount of time to allow for clock skew between the events and matching documents
 * @param conditions Additional Elasticsearch conditions to apply to the search
 */
export async function crossMatchDocuments<TSchema extends TrackIdDocSchemaType>(
  index: string,
  schema: TSchema,
  events: TrackIdDoc[],
  limit = 0,
  clockSkewLeeway = 10 * 1000,
  conditions: estypes.QueryDslQueryContainer[] = [],
): Promise<Map<string, z.infer<TSchema>[]>> {
  const trackIdSet = new Set<string>();
  const itemMap = new Map<string, z.infer<TSchema>[]>();

  let minCreatedTime = Number.MAX_VALUE;
  let maxCreatedTime = -Number.MAX_VALUE;
  for (const event of events) {
    trackIdSet.add(event.trackId);
    minCreatedTime = Math.min(minCreatedTime, event.created);
    maxCreatedTime = Math.max(maxCreatedTime, event.created);
  }

  if (!trackIdSet.size) {
    return itemMap;
  }
  conditions.push({ terms: { track_id: Array.from(trackIdSet) } });
  conditions.push({ range: { created: { gt: minCreatedTime - clockSkewLeeway, lt: maxCreatedTime + clockSkewLeeway } } });

  const res = await elasticClient.search({
    index,
    query: { bool: { must: conditions } },
    size: limit > 0 ? limit : undefined,
    _source: getSchemaKeys(schema, true),
  });

  logger.debug(`Found ${res.hits.hits.length} documents under index ${index} in ${res.took}ms`);

  const items = z.array(schema).parse(mapElasticHits(res.hits.hits)) as z.infer<TSchema>[];

  for (const item of items) {
    const trackId = item.trackId;
    let itemList = itemMap.get(trackId);
    if (!itemList) {
      itemList = [];
      itemMap.set(trackId, itemList);
    }
    itemList.push(item);
  }
  return itemMap;
}
