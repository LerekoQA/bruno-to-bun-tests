import { InferenceItemSchema } from "../models/elastic/inference";
import { convertCase } from "../util/cases";
import { mapElasticHits } from "./util";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";
import { z } from "zod";

export async function getInferenceById(inferenceId: string) {
  const res = await elasticClient.search({
    index: process.env.DA_INFERENCES_ALIAS,
    query: { ids: { values: [inferenceId] } },
    size: 1,
    _source: getSchemaKeys(InferenceItemSchema, true),
  });

  const hit = res.hits.hits[0];
  if (!hit?._id || !hit._source) {
    return null;
  }

  const inferences = z.array(InferenceItemSchema).parse(mapElasticHits(res.hits.hits));
  const inference = inferences[0];
  if (!inference) {
    return null;
  }

  return { ...inference, index: hit._index };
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
