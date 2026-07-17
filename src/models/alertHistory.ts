import { z } from "zod";

import { ModelIdSchema } from "./common/modelId";

// Discriminator shared with the frontend's HistoryItemType (alerting-gui-v3 alerts.schema.ts).
export enum HistoryItemType {
  Event = "event",
  Note = "note",
}

export const AlertHistoryDetectionSchema = z.object({
  inferenceClass: z.string(),
  inferenceProbability: z.number(),
});

export type AlertHistoryDetection = z.infer<typeof AlertHistoryDetectionSchema>;

export const AlertHistoryEventSchema = z.object({
  type: z.literal(HistoryItemType.Event),
  id: z.string(),
  trackId: z.string(),
  created: z.iso.datetime(),
  sensorHumanName: z.string(),
  alert: z.boolean(),
  objectDetections: z.array(AlertHistoryDetectionSchema),
});

export const AlertHistoryNoteSchema = z.object({
  type: z.literal(HistoryItemType.Note),
  userId: ModelIdSchema,
  siteId: ModelIdSchema,
  sensorId: ModelIdSchema.nullable(),
  created: z.iso.datetime(),
  text: z.string(),
});

export const AlertHistoryItemSchema = z.discriminatedUnion("type", [AlertHistoryEventSchema, AlertHistoryNoteSchema]);

export type AlertHistoryItem = z.infer<typeof AlertHistoryItemSchema>;

export const AlertHistoryResponseSchema = z.object({
  records: z.array(AlertHistoryItemSchema),
});
