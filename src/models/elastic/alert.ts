import { z } from "zod";
import { zStringDate } from "../../util/zodHelpers";
import { ModelIdSchema } from "../common/modelId";

const ReviewLogEntrySchema = z.object({
  entryType: z.string(),
  content: z.string().optional(),
  created: zStringDate,
  logUserId: ModelIdSchema.optional(),
  logUsername: z.string().optional(),
  reviewStatus: z.string().optional(),
});

export const AlertSchema = z.object({
  id: z.string(),
  trackId: z.string(),
  alertConfigId: ModelIdSchema.optional(),
  alertConfigName: z.string().optional(),
  alertConfigType: z.string(),
  alertGui: z.boolean(),
  alertImageHeight: z.int(),
  alertImageWidth: z.int(),
  alertType: z.string(), // TODO: Enum
  auraCalloutStatus: z.string().optional(),
  auraCalloutTag: z.string().optional(),
  classLabel: z.string().optional(),
  created: zStringDate,
  dataOrigin: z.string().optional(),
  environment: z.string().optional(),
  filePath: z.string(),
  hubId: ModelIdSchema,
  hubIdStr: z.string(),
  improveAccuracyFlag: z.boolean().optional(),
  improveAccuracyTimestamp: zStringDate.optional(),
  improveAccuracyUserId: ModelIdSchema.optional(),
  improveAccuracyUsername: z.string().optional(),
  lastUpdated: zStringDate,
  message: z.string().optional(),
  orgId: ModelIdSchema,
  priority: z.string().optional(),
  priorityLevel: z.int().optional(),
  priorityReason: z.string().optional(),
  probability: z.number().optional(),
  reasonForFlag: z.string().optional(),
  reviewLogs: z.array(ReviewLogEntrySchema).optional(),
  reviewStatus: z.string(),
  reviewUserId: ModelIdSchema.optional(),
  reviewUsername: z.string().optional(),
  s3Bucket: z.string(),
  s3BucketSecondary: z.string().optional(),
  s3Url: z.string(),
  s3UrlSecondary: z.string().optional(),
  sensorEvent: zStringDate,
  sensorHumanName: z.string(),
  sensorId: ModelIdSchema,
  sensorIdStr: z.string(),
  shortMessage: z.string().optional(),
  siteId: ModelIdSchema,
  siteName: z.string(),
  suppressFlag: z.boolean().optional(),
  timezoneStr: z.string().optional(),
  triggeredRuleEvals: z.array(z.string()),
  vaFilename: z.string(),
  vfFilename: z.string().optional(),
});

export type Alert = z.infer<typeof AlertSchema>;
export type ReviewLogEntry = z.infer<typeof ReviewLogEntrySchema>;

export const AlertListItemSchema = AlertSchema.pick({
  trackId: true,
  classLabel: true,
  message: true,
  shortMessage: true,
  alertType: true,
  priorityLevel: true,
  priorityReason: true,
});

export type AlertListItem = z.infer<typeof AlertListItemSchema>;
