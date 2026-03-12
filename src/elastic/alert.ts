import { AlertSchema } from "../models/elastic/alert";
import { convertCase } from "../util/cases";
import { elasticClient } from "./index";

const AlertLookupSchema = AlertSchema.pick({ orgId: true });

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
