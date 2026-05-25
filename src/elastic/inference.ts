import { setImproveAccuracyFlag } from "../db/queries/timescale/eventFlags";
import { FlaggableType } from "../db/schemas/timescale/eventFlags";
import { type InferenceItem, InferenceItemSchema } from "../models/elastic/inference";
import { convertCase } from "../util/cases";
import { logger as baseLogger } from "../util/logger";
import { isUuidV7 } from "../util/uuidv7";
import { mapElasticHits } from "./util";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";
import { z } from "zod";

const logger = baseLogger.child({ label: "ELASTIC-INFERENCE" });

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
  inference: InferenceItem & { index: string },
  improveAccuracyFlag: boolean,
  userId: number,
  username: string,
  reasonForFlag?: string,
) {
  const flaggedAt = new Date();
  await elasticClient.update({
    index: inference.index,
    id: inference.id,
    refresh: "wait_for",
    doc: convertCase(
      {
        improveAccuracyFlag,
        improveAccuracyUserId: userId,
        improveAccuracyUsername: username,
        improveAccuracyTimestamp: flaggedAt.toISOString(),
        ...(reasonForFlag !== undefined && { reasonForFlag }),
      },
      false,
    ) as Record<string, unknown>,
  });

  // Dual-write to timescale; ES is authoritative during cutover.
  if (!isUuidV7(inference.trackId)) {
    logger.warn("Skipping Timescale dual-write: inference.trackId is not a UUIDv7", {
      trackId: inference.trackId,
      inferenceId: inference.id,
    });
    return;
  }
  try {
    await setImproveAccuracyFlag({
      flaggableType: FlaggableType.Inference,
      flaggableId: inference.trackId,
      flagged: improveAccuracyFlag,
      reason: reasonForFlag,
      userId,
      username,
      flaggedAt,
    });
  } catch (err) {
    logger.error("Timescale dual-write failed (inference improve-accuracy flag)", err);
  }
}
