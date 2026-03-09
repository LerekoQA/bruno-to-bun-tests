import type { estypes } from "@elastic/elasticsearch";

import type { ModelId } from "../models/common/modelId";
import { AlertSchema } from "../models/elastic/alert";
import { convertCase } from "../util/cases";
import { elasticClient } from "./index";
import { buildCommonFilters, type OffsetCursor, searchCollapsedByTrackId } from "./queries";

const AlertLookupSchema = AlertSchema.pick({ orgId: true });

export async function searchAlertsByStatus(
  orgId: ModelId,
  filter: {
    siteIds?: ModelId[];
    sensorIds?: ModelId[];
    alertConfigTypes?: string[];
    startTime: number;
    endTime: number;
    suppressFlag: boolean;
  },
  pagination: { cursor?: OffsetCursor; limit: number },
): Promise<{ trackIds: string[]; totalEvents: number; nextCursor: OffsetCursor | undefined; timeTakenMs: number }> {
  const must = buildCommonFilters(orgId, filter);
  const mustNot: estypes.QueryDslQueryContainer[] = [];

  if (filter.alertConfigTypes?.length) {
    must.push({ terms: { alert_config_type: filter.alertConfigTypes } });
  }

  // silenced = `suppress_flag` is `true`, unsilenced = suppress_flag is false or missing
  if (filter.suppressFlag) {
    must.push({ term: { suppress_flag: true } });
  } else {
    mustNot.push({ term: { suppress_flag: true } });
  }

  return searchCollapsedByTrackId(process.env.DA_ALERTS_ALIAS, { bool: { must, must_not: mustNot } }, pagination);
}

export async function getAlertById(alertId: string) {
  const res = await elasticClient.search({
    index: process.env.DA_ALERTS_ALIAS,
    query: { ids: { values: [alertId] } },
    size: 1,
    _source: ["org_id"],
  });

  const hit = res.hits.hits[0];
  if (!hit?._id || !hit._source) return null;

  const source = AlertLookupSchema.parse(convertCase(hit._source));
  return { index: hit._index, orgId: source.orgId };
}

export async function updateAlertImproveAccuracyFlag(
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
    ),
  });
}

export async function updateAlertSuppressFlag(
  docId: string,
  index: string,
  suppressFlag: boolean,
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
        suppressFlag,
        ...(reasonForFlag !== undefined && { reasonForFlag }),
        ...(suppressFlag && {
          improveAccuracyFlag: true,
          improveAccuracyUserId: userId,
          improveAccuracyUsername: username,
          improveAccuracyTimestamp: new Date().toISOString(),
        }),
      },
      false,
    ),
  });
}
