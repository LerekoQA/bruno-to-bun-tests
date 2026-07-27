import { z } from "@hono/zod-openapi";

import { ModelIdSchema } from "../common/modelId";

// Canonical VMS alert list item: the exact shape GET /vms/alerts/escalated and /unreviewed return
// and that the WS alert feed delivers. Trimmed to the fields that Command actually reads
export const VmsAlertSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  created: z.number(),
  reviewStatus: z.string(),
  classLabel: z.string().nullable(),
  shortMessage: z.string().nullable(),
  alertType: z.string().nullable(),
  priority: z.string().nullable(),
  priorityReason: z.string().nullable(),
  recommendedAction: z.string().nullable(),
  observations: z.array(z.string()).nullable(),
  probability: z.number().nullable(),
  sensorId: ModelIdSchema,
  siteId: ModelIdSchema,
  orgId: ModelIdSchema,
  auraCalloutTag: z.string().nullable(),
  auraCalloutStatus: z.string().nullable(),
  sensorHumanName: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
});
export type VmsAlert = z.infer<typeof VmsAlertSchema>;
