import { z } from "zod";

import { type ObjectDetection, ObjectDetectionSchema } from "../models/elastic/inference";

// TS stores object_detections either as objects or as positional arrays
// (["vehicles", 0.29, x0, y0, x1, y1]); the frontend expects objects. The tuple form is
// transformed into the object shape; `.rest` tolerates extra trailing elements.
const tupleDetectionSchema = z
  .tuple([z.string(), z.number(), z.number().int(), z.number().int(), z.number().int(), z.number().int()])
  .rest(z.unknown())
  .transform(([inferenceClass, inferenceProbability, x0, y0, x1, y1]) => ({ inferenceClass, inferenceProbability, x0, y0, x1, y1 }));

const detectionSchema = z.union([ObjectDetectionSchema, tupleDetectionSchema]);

// Normalize raw TS object_detections to validated ObjectDetection objects, dropping malformed entries.
export function normalizeDetections(raw: unknown): ObjectDetection[] {
  const arr = z.array(z.unknown()).safeParse(raw);
  if (!arr.success) {
    return [];
  }
  return arr.data.flatMap(detection => {
    const parsed = detectionSchema.safeParse(detection);
    return parsed.success ? [parsed.data] : [];
  });
}
