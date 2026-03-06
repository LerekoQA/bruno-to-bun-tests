import type { estypes } from "@elastic/elasticsearch";
import { z } from "zod";

import { ROOT_ORG_ID } from "../guards/shared";
import type { ModelId } from "../models/common/modelId";
import { InferenceSchema } from "../models/elastic/inference";
import { convertCase } from "../util/cases";
import { zStringDate } from "../util/zodHelpers";
import { elasticClient } from "./index";

const InferenceCursorSchema = z.object({ trackId: z.string(), created: zStringDate });

export type InferenceSearchCursor = { created: number; trackId: string };

export async function searchFlaggedInferences(
  orgId: ModelId,
  filter: { siteIds?: ModelId[]; sensorIds?: ModelId[]; startTime: number; endTime: number },
  pagination: { cursor?: InferenceSearchCursor; limit: number },
): Promise<{ trackIds: string[]; totalEvents: number; nextCursor: InferenceSearchCursor | undefined; timeTakenMs: number }> {
  const must: estypes.QueryDslQueryContainer[] = [];

  if (orgId && orgId !== ROOT_ORG_ID) {
    must.push({ term: { org_tree: orgId } });
  }
  if (filter.siteIds?.length) {
    must.push({ terms: { site_id: filter.siteIds } });
  }
  if (filter.sensorIds?.length) {
    must.push({ terms: { sensor_id: filter.sensorIds } });
  }
  must.push({ range: { created: { gte: filter.startTime, lte: filter.endTime } } });
  must.push({ term: { improve_accuracy_flag: true } });

  const query = { bool: { must } };

  const [res, countRes] = await Promise.all([
    elasticClient.search({
      index: process.env.DA_INFERENCES_ALIAS,
      query,
      collapse: { field: "track_id" },
      sort: [{ created: "desc" }, { track_id: "asc" }],
      search_after: pagination.cursor ? [pagination.cursor.created, pagination.cursor.trackId] : undefined,
      size: pagination.limit + 1,
      _source: ["track_id", "created"],
    }),
    // Only fetch total on first page — FE reuses pages[0].totalEvents for subsequent pages
    !pagination.cursor
      ? elasticClient.search({
          index: process.env.DA_INFERENCES_ALIAS,
          query,
          size: 0,
          aggs: { total_events: { cardinality: { field: "track_id", precision_threshold: 40000 } } },
        })
      : Promise.resolve(null),
  ]);

  const rawHits = res.hits.hits;

  let nextCursor: InferenceSearchCursor | undefined;
  if (rawHits.length > pagination.limit) {
    rawHits.pop();
    const lastHit = rawHits[rawHits.length - 1];
    if (lastHit?.sort) {
      nextCursor = { created: lastHit.sort[0] as number, trackId: lastHit.sort[1] as string };
    }
  }

  const trackIds = z
    .array(z.object({ trackId: z.string() }))
    .parse(rawHits.map(hit => convertCase(hit._source)))
    .map(i => i.trackId);

  const totalEvents = (countRes?.aggregations?.total_events as { value: number } | undefined)?.value ?? trackIds.length;

  return { trackIds, totalEvents, nextCursor, timeTakenMs: res.took };
}

const InferenceLookupSchema = InferenceSchema.pick({ orgId: true });

export async function getInferenceById(inferenceId: string) {
  const res = await elasticClient.search({
    index: process.env.DA_INFERENCES_ALIAS,
    query: { ids: { values: [inferenceId] } },
    size: 1,
    _source: ["org_id"],
  });

  const hit = res.hits.hits[0];
  if (!hit?._id || !hit._source) return null;

  const source = InferenceLookupSchema.parse(convertCase(hit._source));
  return { index: hit._index, orgId: source.orgId };
}

export async function updateInferenceImproveAccuracyFlag(
  docId: string,
  index: string,
  improveAccuracyFlag: boolean,
  userId: number,
  username: string,
  reasonForFlag?: string,
) {
  await elasticClient.update({
    index,
    id: docId,
    refresh: "wait_for",
    doc: convertCase(
      {
        improveAccuracyFlag,
        improveAccuracyUserId: userId,
        improveAccuracyUsername: username,
        improveAccuracyTimestamp: new Date().toISOString(),
        ...(reasonForFlag !== undefined && { reasonForFlag }),
      },
      false,
    ) as Record<string, unknown>,
  });
}
