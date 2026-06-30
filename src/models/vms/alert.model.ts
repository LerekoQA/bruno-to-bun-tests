import { z } from "@hono/zod-openapi";
import { ModelIdSchema } from "../common/modelId";

// Canonical VMS alert list item: the exact shape GET /vms/alerts/escalated and /unreviewed return
// and that the WS alert feed delivers. `escalatedAt` is set only by /escalated; `suppressFlag`
// lets clients react to silence/suppression.
export const VmsAlertSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  created: z.number(),
  reviewStatus: z.string(),
  classLabel: z.string().nullable(),
  message: z.string().nullable(),
  shortMessage: z.string().nullable(),
  alertType: z.string().nullable(),
  priority: z.string().nullable(),
  priorityReason: z.string().nullable(),
  recommendedAction: z.string().nullable(),
  alertIqConfidence: z.number().nullable(),
  observations: z.array(z.string()).nullable(),
  probability: z.number().nullable(),
  sensorId: ModelIdSchema,
  siteId: ModelIdSchema,
  orgId: ModelIdSchema,
  alertImageHeight: z.number().int().nullable(),
  alertImageWidth: z.number().int().nullable(),
  timezoneStr: z.string().nullable(),
  auraCalloutTag: z.string().nullable(),
  auraCalloutStatus: z.string().nullable(),
  suppressFlag: z.boolean().nullable(),
  sensorHumanName: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  imageUrl: z.string().nullable(),
  escalatedAt: z.number().optional(),
});
export type VmsAlert = z.infer<typeof VmsAlertSchema>;
