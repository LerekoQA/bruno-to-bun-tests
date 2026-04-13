import type { estypes } from "@elastic/elasticsearch";

import { VideoSchema } from "../models/elastic/video";
import { convertCase } from "../util/cases";
import { logger } from "../util/logger";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";

export async function getVideoByTrackId(trackId: string, createdRange: { gte: number; lte?: number }) {
  const conditions: estypes.QueryDslQueryContainer[] = [{ match: { track_id: trackId } }, { range: { created: createdRange } }];

  const res = await elasticClient.search({
    index: process.env.DA_VIDEOS_ALIAS,
    query: { bool: { must: conditions } },
    sort: [{ created: "desc" }],
    size: 1,
    _source: getSchemaKeys(VideoSchema, true),
  });

  const source = convertCase(res.hits.hits[0]?._source);

  if (!source) {
    return undefined;
  }

  const { data, success, error } = VideoSchema.safeParse(source);
  if (!success) {
    logger.warn(`Skipping invalid video for track ${trackId}: ${error.message}`);
    return undefined;
  }
  return data;
}

export async function getVideoByAlertId(alertId: string, createdRange: { gte: number; lte?: number }) {
  const conditions: estypes.QueryDslQueryContainer[] = [{ term: { alert_id: alertId } }, { range: { created: createdRange } }];

  const res = await elasticClient.search({
    index: process.env.DA_VIDEOS_ALIAS,
    query: { bool: { must: conditions } },
    sort: [{ created: "desc" }],
    size: 1,
    _source: getSchemaKeys(VideoSchema, true),
  });

  const source = convertCase(res.hits.hits[0]?._source);

  if (!source) {
    return undefined;
  }

  const { data, success, error } = VideoSchema.safeParse(source);
  if (!success) {
    logger.warn(`Skipping invalid video in entry ${alertId}: ${error.message}`);
    return undefined;
  }
  return data;
}
