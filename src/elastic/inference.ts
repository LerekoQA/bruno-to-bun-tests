import { InferenceSchema } from "../models/elastic/inference";
import { convertCase } from "../util/cases";
import { elasticClient } from "./index";

const InferenceLookupSchema = InferenceSchema.pick({ orgId: true });

export async function getInferenceById(inferenceId: string) {
  const res = await elasticClient.search({
    index: process.env.DA_INFERENCES_ALIAS,
    query: { ids: { values: [inferenceId] } },
    size: 1,
    _source: ["org_id"],
  });

  const hit = res.hits.hits[0];
  if (!hit?._id || !hit._source) {
    return null;
  }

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
