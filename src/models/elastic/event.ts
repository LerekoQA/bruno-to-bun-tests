import { z } from "zod";
import { zStringDate } from "../../util/zodHelpers";
import { ModelIdSchema } from "../common/modelId";
import { AlertListItemSchema } from "./alert";

export enum EventType {
  All = "all",
  Filtered = "filtered",
  Alerted = "alerted",
  Flagged = "flagged",
  Silenced = "silenced",
  Unsilenced = "unsilenced",
}

export const EventTypeEnum = z.enum(Object.values(EventType));

export const DeepAlertEventSchema = z.object({
  trackId: z.string(), // Track ID is the unique identifier that we can use to group events, inferences and alerts
  alert: z.boolean().default(false),
  alerts: z.array(AlertListItemSchema).optional(),
  created: zStringDate,
  nativeDepth: z.number().int(),
  nativeHeight: z.number().int(),
  nativeWidth: z.number().int(),
  orgId: ModelIdSchema,
  sensorEvent: zStringDate,
  sensorHumanName: z.string(),
  sensorId: ModelIdSchema,
  sensorIdStr: z.string(),
  siteId: ModelIdSchema,
  siteName: z.string(),
  // Optional fields
  alertConfigTypesAlerted: z.array(z.string()).optional(),
});

export type DeepAlertEvent = z.infer<typeof DeepAlertEventSchema>;

export const EventListItemSchema = DeepAlertEventSchema.pick({
  trackId: true,
  alert: true,
  alerts: true,
  siteId: true,
  orgId: true,
  siteName: true,
  sensorId: true,
  sensorIdStr: true,
  sensorHumanName: true,
  sensorEvent: true,
  created: true,
});

export type EventListItem = z.infer<typeof EventListItemSchema>;
