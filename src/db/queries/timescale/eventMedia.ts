import { and, between, inArray } from "drizzle-orm";

import { alert } from "@/db/schemas/timescale/alert";
import { inference } from "@/db/schemas/timescale/inference";
import { timescale } from "@/db/timescale";
import type { AlertMediaRow, InferenceMediaRow } from "@/util/eventMedia";

import { childIdRangeBounds } from "./idBounds";

// Narrow, media-only selects (kept separate from getAlertsByEventIds so the Review list never
// decompresses image columns it does not display). Id bounds prune chunks; never query child
// hypertables on event_id alone.
export async function getAlertMediaByEventIds(
  eventIds: string[],
  bounds: { minId: string; maxId: string },
): Promise<Map<string, AlertMediaRow[]>> {
  if (!eventIds.length) {
    return new Map();
  }
  const { lower, upper } = childIdRangeBounds(bounds.minId, bounds.maxId);
  const rows = await timescale
    .select({
      eventId: alert.eventId,
      id: alert.id,
      filePath: alert.filePath,
      vaFilename: alert.vaFilename,
      s3Bucket: alert.s3Bucket,
      s3BucketSecondary: alert.s3BucketSecondary,
      alertImageWidth: alert.alertImageWidth,
      alertImageHeight: alert.alertImageHeight,
    })
    .from(alert)
    .where(and(between(alert.id, lower, upper), inArray(alert.eventId, eventIds)));
  return Map.groupBy(rows, row => row.eventId);
}

export async function getInferenceMediaByEventIds(
  eventIds: string[],
  bounds: { minId: string; maxId: string },
): Promise<Map<string, InferenceMediaRow[]>> {
  if (!eventIds.length) {
    return new Map();
  }
  const { lower, upper } = childIdRangeBounds(bounds.minId, bounds.maxId);
  const rows = await timescale
    .select({
      eventId: inference.eventId,
      id: inference.id,
      vfFilename: inference.vfFilename,
      vfImageWidth: inference.vfImageWidth,
      vfImageHeight: inference.vfImageHeight,
      s3Url: inference.s3Url,
      s3Bucket: inference.s3Bucket,
      filePath: inference.filePath,
      startByte: inference.startByte,
      endByte: inference.endByte,
      objectDetections: inference.objectDetections,
    })
    .from(inference)
    .where(and(between(inference.id, lower, upper), inArray(inference.eventId, eventIds)));
  return Map.groupBy(rows, row => row.eventId);
}
