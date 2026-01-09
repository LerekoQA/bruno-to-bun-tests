import { z } from "zod";
import { zStringDate } from "../../util/zodHelpers";
import { ModelIdSchema } from "../common/modelId";
import { AlertListItemSchema } from "./alert";

export const DeepAlertEventSchema = z.object({
  trackId: z.string(), // Track ID is the unique identifier that we can use to group events, inferences and alerts
  alert: z.boolean().default(false),
  alerts: z.array(AlertListItemSchema).optional(),
  alertConfigTypes: z.array(z.string()),
  hubId: ModelIdSchema,
  created: zStringDate,
  dataOrigin: z.string(),
  hubIdStr: z.string(),
  nativeDepth: z.number().int(),
  nativeHeight: z.number().int(),
  nativeWidth: z.number().int(),
  orgId: ModelIdSchema,
  orgTree: z.array(ModelIdSchema.nullable()),
  sensorEvent: zStringDate,
  sensorHumanName: z.string(),
  sensorId: ModelIdSchema,
  sensorIdStr: z.string(),
  siteId: ModelIdSchema,
  siteName: z.string(),
  // Optional fields
  alertConfigIds: z.array(ModelIdSchema).optional(),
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
