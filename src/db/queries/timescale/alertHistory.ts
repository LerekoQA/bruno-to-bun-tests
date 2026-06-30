import { and, between, inArray } from "drizzle-orm";
import type { AlertHistoryDetection } from "../../../models/alertHistory";
import { normalizeDetections } from "../../../util/timescaleDetections";
import { alert } from "../../schemas/timescale/alert";
import { inference } from "../../schemas/timescale/inference";
import { timescale } from "../../timescale";
import { childIdBounds } from "./idBounds";

function childBounds(minId: string, maxId: string) {
  return { lower: childIdBounds(minId).lower, upper: childIdBounds(maxId).upper };
}

export async function getAlertDetectionsByEventIds(
  eventIds: string[],
  bounds: { minId: string; maxId: string },
): Promise<Map<string, AlertHistoryDetection[]>> {
  if (!eventIds.length) {
    return new Map();
  }

  const { lower, upper } = childBounds(bounds.minId, bounds.maxId);
  const rows = await timescale
    .select({ eventId: alert.eventId, probability: alert.probability, classLabel: alert.classLabel })
    .from(alert)
    .where(and(between(alert.id, lower, upper), inArray(alert.eventId, eventIds)));

  const detections = new Map<string, AlertHistoryDetection[]>();
  for (const row of rows) {
    if (detections.has(row.eventId)) {
      continue;
    }

    const inferenceProbability = row.probability;
    const inferenceClass = row.classLabel;
    const hasDetection = inferenceProbability !== null && inferenceClass !== null;

    detections.set(row.eventId, hasDetection ? [{ inferenceClass, inferenceProbability }] : []);
  }
  return detections;
}

export async function getRepresentativeDetectionsByEventIds(
  eventIds: string[],
  bounds: { minId: string; maxId: string },
): Promise<Map<string, AlertHistoryDetection[]>> {
  if (!eventIds.length) {
    return new Map();
  }
  const { lower, upper } = childBounds(bounds.minId, bounds.maxId);
  const rows = await timescale
    .select({ eventId: inference.eventId, objectDetections: inference.objectDetections })
    .from(inference)
    .where(and(between(inference.id, lower, upper), inArray(inference.eventId, eventIds)));

  const best = new Map<string, { topProbability: number; detections: AlertHistoryDetection[] }>();
  for (const row of rows) {
    const detections: AlertHistoryDetection[] = normalizeDetections(row.objectDetections).map(d => ({
      inferenceClass: d.inferenceClass,
      inferenceProbability: d.inferenceProbability,
    }));
    if (!detections.length) {
      continue;
    }
    const topProbability = Math.max(...detections.map(d => d.inferenceProbability));
    const current = best.get(row.eventId);
    if (!current || topProbability > current.topProbability) {
      best.set(row.eventId, { topProbability, detections });
    }
  }

  const result = new Map<string, AlertHistoryDetection[]>();
  for (const [eventId, value] of best) {
    result.set(eventId, value.detections);
  }
  return result;
}
