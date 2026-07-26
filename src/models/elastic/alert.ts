import { z } from "zod";

import { zEpochDate, zLenientString } from "@/util/zodHelpers";

import { ModelIdSchema } from "../common/modelId";

export enum AlertType {
  HubReconnect = "hub_reconnect",
  SensorReconnect = "sensor_reconnect",
  Motion = "motion",
  HubDisconnect = "hub_disconnect",
  HubDisconnectReminder = "hub_disconnect_reminder",
  SensorAnalyticsDisconnect = "sensor_analytics_disconnect",
  SensorAnalyticsDisconnectReminder = "sensor_analytics_disconnect_reminder",
  SensorAnalyticsReconnect = "sensor_analytics_reconnect",
  SensorDisconnect = "sensor_disconnect",
  SensorDisconnectReminder = "sensor_disconnect_reminder",
  Snapshot = "snapshot",
  Object = "object",
  Analytics = "analytics",
  Detector = "detector",
  FlaggedImage = "flagged_image",
  SilencedImage = "silenced_image",
  UnsilencedImage = "unsilenced_image",
  Scheduled = "scheduled",
  Health = "health",
}

export const AlertTypeEnum = z.enum(Object.values(AlertType));

export const ReviewLogEntrySchema = z.object({
  entryType: z.string(),
  content: z.string().optional(),
  created: zEpochDate,
  // Nullish, not optional: system writers (e.g. the Aura poller) record log_user_id: null.
  // The python pipeline's auto-escalate writer records log_user_id: 0; normalize it to null.
  logUserId: z.preprocess(v => (v === 0 ? null : v), ModelIdSchema.nullish()),
  logUsername: z.string().optional(),
  reviewStatus: z.string().optional(),
});

export const AlertSchema = z.object({
  id: z.string(), // ElasticSearch documentId
  index: z.string(), // Exact index the document was found in
  // Falls back to the ES `_id` if absent on the doc — see `withAlertTrackIdFallback` in elastic/alert.ts.
  trackId: z.string(),
  alertConfigId: ModelIdSchema.optional(),
  alertConfigName: z.string().optional(),
  alertConfigType: z.string(),
  alertGui: z.boolean(),
  alertImageHeight: z.int(),
  alertImageWidth: z.int(),
  alertType: z.string(), // TODO: Enum
  auraCalloutStatus: z.string().optional(),
  // The python alerting_rest_server writes the raw numeric AURA callout id.
  auraCalloutTag: zLenientString.optional(),
  classLabel: z.string().optional(),
  created: zEpochDate,
  dataOrigin: z.string().optional(),
  environment: z.string().optional(),
  filePath: z.string(),
  hubId: ModelIdSchema,
  hubIdStr: z.string(),
  improveAccuracyFlag: z.boolean().optional(),
  improveAccuracyTimestamp: zEpochDate.optional(),
  improveAccuracyUserId: ModelIdSchema.optional(),
  improveAccuracyUsername: z.string().optional(),
  lastUpdated: zEpochDate,
  message: z.string().optional(),
  observations: z.array(z.string()).optional(), // AlertIQ observations
  orgId: ModelIdSchema,
  priority: z.string().optional(),
  priorityReason: z.string().optional(),
  probability: z.number().optional(),
  reasonForFlag: z.string().nullish(),
  recommendedAction: z.string().optional(), // AlertIQ recommended action e.g. "dismiss", "monitor", "escalate"
  reviewLogs: z.array(ReviewLogEntrySchema).optional(),
  reviewStatus: z.string(),
  reviewUserId: ModelIdSchema.optional(),
  reviewUsername: z.string().optional(),
  s3Bucket: z.string(),
  s3BucketSecondary: z.string().optional(),
  s3Url: z.string(),
  s3UrlSecondary: z.string().optional(),
  sensorEvent: zEpochDate,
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
  id: true,
  trackId: true,
  classLabel: true,
  message: true,
  shortMessage: true,
  alertType: true,
  reasonForFlag: true,
  improveAccuracyFlag: true,
  improveAccuracyUsername: true,
  improveAccuracyTimestamp: true,
});

export type AlertListItem = z.infer<typeof AlertListItemSchema>;

export const VmsAlertListItemSchema = AlertSchema.pick({
  id: true,
  trackId: true,
  classLabel: true,
  created: true,
  sensorId: true,
  sensorHumanName: true,
  sensorEvent: true,
  improveAccuracyFlag: true,
  message: true,
  shortMessage: true,
  alertType: true,
  priority: true,
  priorityReason: true,
  probability: true,
  recommendedAction: true,
  observations: true,
  reviewStatus: true,
  siteId: true,
  orgId: true,
  hubId: true,
  timezoneStr: true,
  filePath: true,
  vaFilename: true,
  vfFilename: true,
  s3Bucket: true,
  alertImageWidth: true,
  alertImageHeight: true,
});

export type VmsAlertListItem = z.infer<typeof VmsAlertListItemSchema>;

export const VmsStreamAlertSchema = VmsAlertListItemSchema.omit({
  filePath: true,
  vaFilename: true,
  vfFilename: true,
  s3Bucket: true,
}).extend({
  thumbnailUrl: z.string(),
});

export type VmsStreamAlert = z.infer<typeof VmsStreamAlertSchema>;
