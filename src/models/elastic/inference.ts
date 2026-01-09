import { z } from "zod";
import { zStringDate } from "../../util/zodHelpers";
import { ModelIdSchema } from "../common/modelId";

const ObjectDetectionSchema = z.object({
  inferenceClass: z.string(),
  inferenceProbability: z.number(),
  x0: z.number().int(),
  y0: z.number().int(),
  x1: z.number().int(),
  y1: z.number().int(),
});

export const InferenceSchema = z.object({
  trackId: z.string(),
  created: zStringDate,
  sensorEvent: zStringDate,
  classifier: z.string(),
  recordType: z.string(),
  sensorIdStr: z.string(),
  sensorId: ModelIdSchema,
  hubIdStr: z.string(),
  hubId: ModelIdSchema,
  siteName: z.string(),
  siteId: ModelIdSchema,
  orgId: ModelIdSchema,
  orgTree: z.array(ModelIdSchema),
  vfImageHeight: z.number().int(),
  vfImageWidth: z.number().int(),
  vfFilename: z.string(),
  s3Url: z.string(),
  s3Bucket: z.string(),
  filePath: z.string(),
  startByte: z.number().int(),
  endByte: z.number().int(),
  improveAccuracyFlag: z.boolean().optional(),
  reasonForFlag: z.string().optional(),
  improveAccuracyUsername: z.string().optional(),
  improveAccuracyUserId: ModelIdSchema.optional(),
  improveAccuracyTimestamp: zStringDate.optional(),
  clientReference: z.string().optional(),
  objectDetections: z.array(ObjectDetectionSchema).optional(),
  llmResult: z.string().optional(),
});

export type Inference = z.infer<typeof InferenceSchema>;
export type ObjectDetection = z.infer<typeof ObjectDetectionSchema>;

export const InferenceItemSchema = InferenceSchema.pick({
  trackId: true,
  created: true,
  classifier: true,
  recordType: true,
  vfImageWidth: true,
  vfImageHeight: true,
  improveAccuracyFlag: true,
  improveAccuracyTimestamp: true,
  improveAccuracyUserId: true,
  improveAccuracyUsername: true,
  objectDetections: true,
  llmResult: true,
});

export type InferenceItem = z.infer<typeof InferenceItemSchema>;
