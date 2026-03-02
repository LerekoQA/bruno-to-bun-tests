import { AlertSchema } from "../models/elastic/alert";
import { convertCase } from "../util/cases";
import { elasticClient } from "./index";

const AlertLookupSchema = AlertSchema.pick({ orgId: true, trackId: true });

export async function getAlertByTrackId(trackId: string) {
  const res = await elasticClient.search({
    index: process.env.DA_ALERTS_ALIAS,
    query: { term: { track_id: trackId } },
    size: 1,
    _source: ["org_id", "track_id"],
  });

  const hit = res.hits.hits[0];
  if (!hit?._id || !hit._source) return null;

  const source = AlertLookupSchema.parse(convertCase(hit._source));
  return { id: hit._id, index: hit._index, orgId: source.orgId };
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
    doc: convertCase({
      improveAccuracyFlag,
      improveAccuracyUserId: userId,
      improveAccuracyUsername: username,
      improveAccuracyTimestamp: new Date().toISOString(),
      ...(reasonForFlag !== undefined && { reasonForFlag }),
    }, false) as Record<string, unknown>,
  });
}

export async function updateAlertSuppressFlag(docId: string, index: string, suppressFlag: boolean, reasonForFlag?: string) {
  await elasticClient.update({
    index,
    id: docId,
    doc: convertCase({
      suppressFlag,
      ...(reasonForFlag !== undefined && { reasonForFlag }),
    }, false) as Record<string, unknown>,
  });
}
