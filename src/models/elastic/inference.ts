import { z } from "zod";
import { zEpochDate } from "../../util/zodHelpers";
import { ModelIdSchema } from "../common/modelId";

export const ObjectDetectionSchema = z.object({
  inferenceClass: z.string(),
  inferenceProbability: z.number(),
  x0: z.number().int(),
  y0: z.number().int(),
  x1: z.number().int(),
  y1: z.number().int(),
});

export const InferenceSchema = z.object({
  id: z.string(),
  trackId: z.string(),
  created: zEpochDate,
  classifier: z.string().optional(),
  recordType: z.string(),
  sensorIdStr: z.string(),
  sensorId: ModelIdSchema,
  siteId: ModelIdSchema,
  orgId: ModelIdSchema,
  vfImageHeight: z.number().int(),
  vfImageWidth: z.number().int(),
  vfFilename: z.string(),
  s3Url: z.string(),
  s3Bucket: z.string(),
  filePath: z.string(),
  startByte: z.number().int(),
  endByte: z.number().int(),
  improveAccuracyFlag: z.boolean().optional(),
  reasonForFlag: z.string().nullish(),
  improveAccuracyUsername: z.string().optional(),
  improveAccuracyUserId: ModelIdSchema.optional(),
  improveAccuracyTimestamp: zEpochDate.optional(),
  objectDetections: z.array(ObjectDetectionSchema).optional(),
  llmResult: z.string().optional(),
});

export type Inference = z.infer<typeof InferenceSchema>;
export type ObjectDetection = z.infer<typeof ObjectDetectionSchema>;

export const InferenceItemSchema = InferenceSchema.pick({
  id: true,
  trackId: true,
  created: true,
  classifier: true,
  recordType: true,
  orgId: true,
  vfImageWidth: true,
  vfImageHeight: true,
  vfFilename: true,
  s3Url: true,
  s3Bucket: true,
  filePath: true,
  startByte: true,
  endByte: true,
  improveAccuracyFlag: true,
  reasonForFlag: true,
  improveAccuracyTimestamp: true,
  improveAccuracyUserId: true,
  improveAccuracyUsername: true,
  objectDetections: true,
  llmResult: true,
});

export type InferenceItem = z.infer<typeof InferenceItemSchema>;
