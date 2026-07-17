import { z } from "@hono/zod-openapi";

import { ModelIdSchema } from "../common/modelId";
import { VmsAlertSchema } from "../vms/alert.model";

// The Redis-stream wire payload: the canonical VMS alert minus the enriched/signed fields, plus the
// raw storage fields the reader signs image URLs from. `escalatedAt` is not carried on the stream.
export const StreamAlertRowSchema = VmsAlertSchema.omit({
  sensorHumanName: true,
  thumbnailUrl: true,
  imageUrl: true,
  escalatedAt: true,
}).extend({
  filePath: z.string().nullable(),
  vaFilename: z.string().nullable(),
  s3Bucket: z.string().nullable(),
  // User behind the change, when one is recorded (reviewer/flagger). Omitted for system/untracked
  // changes (creation, plain column updates) so clients only notify on attributable updates.
  lastUpdatedBy: ModelIdSchema.optional(),
  // epoch ms of the alert's last update; omitted for never-updated alerts (last_updated NULL).
  lastUpdatedAt: z.number().optional(),
});
export type StreamAlertRow = z.infer<typeof StreamAlertRowSchema>;
