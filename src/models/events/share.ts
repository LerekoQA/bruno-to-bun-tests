import { z } from "zod";

import { zEventAnnotation } from "./annotations";

const shareEventBaseDtoSchema = z.object({
  annotations: z.array(zEventAnnotation),
  stageWidth: z.number().positive(),
  stageHeight: z.number().positive(),
  note: z.string().optional(),
  recipients: z.array(z.email()).min(1),
  eventLink: z.url(),
});

export enum EventImageSourceType {
  Inference = "inference",
  Alert = "alert",
}

const alertImageSourceSchema = z.object({ imageSource: z.literal(EventImageSourceType.Alert), alertId: z.string() });

const inferenceImageSourceSchema = z.object({ imageSource: z.literal(EventImageSourceType.Inference), inferenceId: z.string() });

export type AlertImageSource = z.infer<typeof alertImageSourceSchema>;
export type InferenceImageSource = z.infer<typeof inferenceImageSourceSchema>;
export type EventImageSource = AlertImageSource | InferenceImageSource;

// urlSecondary is only ever populated for alert sources with a recorded, configured secondary bucket.
export type ResolvedImageUrl = { url: string; urlSecondary?: string };

export const shareEventDtoSchema = z.discriminatedUnion("imageSource", [
  shareEventBaseDtoSchema.merge(alertImageSourceSchema),
  shareEventBaseDtoSchema.merge(inferenceImageSourceSchema),
]);
