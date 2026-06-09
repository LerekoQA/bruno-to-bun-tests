import type { estypes } from "@elastic/elasticsearch";
import z from "zod";

import { ROOT_ORG_ID } from "../guards/shared";
import type { ModelId } from "../models/common/modelId";
import type { EventListBaseFilters } from "../util/events";
import { logger } from "../util/logger";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";
import { mapElasticHits } from "./util";

export type OffsetCursor = { offset: number };
export type SearchAfterPoint = { created: number; trackId: string };
export type FlaggedSearchAfterCursor = { alerts?: SearchAfterPoint; inferences?: SearchAfterPoint };
export type FlaggedItem = SearchAfterPoint & { source: "alerts" | "inferences" };

/**
 * Per-stream flagged cursor at the end of a walked prefix. For callers that post-filter
 * and stop partway through a batch — lets them resume from the stop point instead of
 * the batch end (which would skip unconsumed items). Each stream falls back to `prior`
 * if the prefix contains no items from it.
 */
export function cursorAfterWalking(prior: FlaggedSearchAfterCursor | undefined, walked: FlaggedItem[]): FlaggedSearchAfterCursor {
  let alerts = prior?.alerts;
  let inferences = prior?.inferences;
  for (const item of walked) {
    const point = { created: item.created, trackId: item.trackId };
    if (item.source === "alerts") {
      alerts = point;
    } else {
      inferences = point;
    }
  }
  const result: FlaggedSearchAfterCursor = {};
  if (alerts) {
    result.alerts = alerts;
  }
  if (inferences) {
    result.inferences = inferences;
  }
  return result;
}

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
 * Merge two streams (each already sorted by created desc, trackId asc) into the top-K
 * unique trackIds, in the same global order. Mutates `seen` — pass the same set across
 * iterations to dedupe cumulatively. Returns how many items were consumed from each
 * input (including dedup-skipped ones) so the caller can advance per-stream cursors.
 *
 * Tiebreaker `(created equal → smaller trackId first)` matches the ES sort
 * `[{created: desc}, {track_id: asc}]` so a code-side merge is consistent with what
 * each per-stream ES query would produce on its own.
 */
export function mergeDedupeByCreated<T extends SearchAfterPoint>(
  streamA: T[],
  streamB: T[],
  limit: number,
  seen: Set<string> = new Set(),
): { top: T[]; aConsumed: number; bConsumed: number } {
  const top: T[] = [];
  let iA = 0;
  let iB = 0;

  while (top.length < limit) {
    const a = streamA[iA];
    const b = streamB[iB];
    let item: T;
    if (a && b) {
      // Pick the most recent of the two streams
      if (a.created > b.created || (a.created === b.created && a.trackId <= b.trackId)) {
        item = a;
        iA++;
      } else {
        item = b;
        iB++;
      }
    } else if (a) {
      item = a;
      iA++;
    } else if (b) {
      item = b;
      iB++;
    } else {
      break;
    }

    if (!seen.has(item.trackId)) {
      seen.add(item.trackId);
      top.push(item);
    }
  }

  return { top, aConsumed: iA, bConsumed: iB };
}

function toSortPoint(hit: estypes.SearchHit): SearchAfterPoint | null {
  const [createdRaw, trackId] = hit.sort ?? [];
  if (typeof trackId !== "string") {
    return null;
  }
  const created = Number(createdRaw);
  if (!Number.isFinite(created)) {
    return null;
  }
  return { created, trackId };
}

// Guards against pathological data (e.g. a sensor flagging thousands of alerts on a
// single track) from looping forever when cross-stream dedup leaves pages under-filled.
const FLAGGED_MAX_ITERATIONS = 10;

/**
 * Flagged (improve_accuracy_flag=true) track IDs across alerts and inferences, merged
 * and deduped by track_id. Two parallel sorted-per-index queries with `search_after` —
 * much faster than a composite agg, which must evaluate every matching doc.
 *
 * We don't use `collapse`: it returns 0 hits on pages after the first when combined with
 * `search_after` on the current ES cluster. Code-side dedup is equivalent for the
 * ~1-flagged-doc-per-track common case; the rare multi-doc case can surface the same
 * event on two consecutive pages (harmless).
 */
export async function searchFlaggedByTrackIdSorted(
  alertsIndex: string,
  inferencesIndex: string,
  query: estypes.QueryDslQueryContainer,
  pagination: { cursor?: FlaggedSearchAfterCursor; limit: number; skipTotal?: boolean },
): Promise<{ items: FlaggedItem[]; totalEvents: number; nextCursor: FlaggedSearchAfterCursor | undefined; timeTakenMs: number }> {
  const fetchSize = pagination.limit + 1;

  type Page = { items: FlaggedItem[]; exhausted: boolean; tookMs: number };
  const fetchPage = async (
    index: string,
    source: FlaggedItem["source"],
    after: SearchAfterPoint | undefined,
    exhausted: boolean,
  ): Promise<Page> => {
    if (exhausted) {
      return { items: [], exhausted: true, tookMs: 0 };
    }
    const res = await elasticClient.search({
      index,
      query,
      sort: [{ created: "desc" }, { track_id: "asc" }],
      search_after: after && [after.created, after.trackId],
      size: fetchSize,
      _source: false,
    });
    const items: FlaggedItem[] = [];
    for (const hit of res.hits.hits) {
      const point = toSortPoint(hit);
      if (point) {
        items.push({ ...point, source });
      }
    }
    return { items, exhausted: items.length < fetchSize, tookMs: res.took ?? 0 };
  };

  // Fire in parallel with iter 1 (first page only, and only when the caller wants it).
  const totalPromise =
    pagination.cursor || pagination.skipTotal
      ? undefined
      : elasticClient.search({
          index: [alertsIndex, inferencesIndex],
          query,
          size: 0,
          aggs: { total_tracks: { cardinality: { field: "track_id" } } },
        });

  let alertsCursor = pagination.cursor?.alerts;
  let inferencesCursor = pagination.cursor?.inferences;
  let alertsExhausted = false;
  let inferencesExhausted = false;
  let maxTookMs = 0;

  const items: FlaggedItem[] = [];
  const seen = new Set<string>();

  for (let iter = 0; iter < FLAGGED_MAX_ITERATIONS; iter++) {
    if (items.length >= pagination.limit) {
      break;
    }
    if (alertsExhausted && inferencesExhausted) {
      break;
    }

    const pages: [Page, Page] = await Promise.all([
      fetchPage(alertsIndex, "alerts", alertsCursor, alertsExhausted),
      fetchPage(inferencesIndex, "inferences", inferencesCursor, inferencesExhausted),
    ]);
    const [alertsPage, inferencesPage] = pages;

    alertsExhausted = alertsPage.exhausted;
    inferencesExhausted = inferencesPage.exhausted;
    maxTookMs = Math.max(maxTookMs, alertsPage.tookMs, inferencesPage.tookMs);

    const merged = mergeDedupeByCreated(alertsPage.items, inferencesPage.items, pagination.limit - items.length, seen);
    for (const item of merged.top) {
      items.push(item);
    }

    // Advance each cursor past the last item we WALKED past (including dedup-skipped
    // ones), not just the last kept. Otherwise the next page re-fetches discarded dups.
    alertsCursor = alertsPage.items[merged.aConsumed - 1] ?? alertsCursor;
    inferencesCursor = inferencesPage.items[merged.bConsumed - 1] ?? inferencesCursor;
  }

  const totalRes = await totalPromise;
  const totalEvents = (totalRes?.aggregations?.total_tracks as { value?: number } | undefined)?.value ?? items.length;

  const hasMore = !alertsExhausted || !inferencesExhausted;
  const nextCursor: FlaggedSearchAfterCursor | undefined = hasMore
    ? {
        ...(alertsCursor && { alerts: alertsCursor }),
        ...(inferencesCursor && { inferences: inferencesCursor }),
      }
    : undefined;

  return { items, totalEvents, nextCursor, timeTakenMs: maxTookMs };
}

type TrackIdDocSchemaType = z.ZodObject<z.ZodRawShape> & z.ZodType<{ trackId: string }>;
export type TrackIdDoc = { trackId: string; created: number };

// Explicitly set the max number of hits to return for cross-match queries. If left unset, ES was using 10
const CROSS_MATCH_MAX_HITS = 10_000;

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
    size: limit > 0 ? limit : CROSS_MATCH_MAX_HITS,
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
