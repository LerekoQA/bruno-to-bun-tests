import { z } from "zod";

import { ObjectDetectionSchema } from "../elastic/inference";
import { EventImageSourceType } from "./share";

export const EventMediaImageSchema = z.object({
  type: z.enum(EventImageSourceType),
  url: z.string(),
  // Secondary-bucket signed URL, alert images only; absent when no secondary copy is configured.
  urlSecondary: z.string().optional(),
  // Server-resized JPEG (alert images only for now — inference thumbnails deferred);
  // always a relative v2 path, the GUI prepends its v2 host.
  thumbnailUrl: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  objectDetections: z.array(ObjectDetectionSchema).optional(),
});

export const EventMediaSchema = z.object({
  images: z.array(EventMediaImageSchema),
  totalImages: z.number(),
});

export type EventMediaImage = z.infer<typeof EventMediaImageSchema>;
export type EventMedia = z.infer<typeof EventMediaSchema>;
