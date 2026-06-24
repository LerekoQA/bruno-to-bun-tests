import { and, between, desc, eq, gte, inArray } from "drizzle-orm";

import { type AlertRow, alert } from "../../schemas/timescale/alert";
import { type EventRow, event } from "../../schemas/timescale/event";
import { type EventFlagRow, type FlaggableType, eventFlags } from "../../schemas/timescale/eventFlags";
import { type EventReviewRow, ReviewableType, eventReview } from "../../schemas/timescale/eventReview";
import { type InferenceRow, inference } from "../../schemas/timescale/inference";
import { type VideoRow, video } from "../../schemas/timescale/video";
import { timescale } from "../../timescale";
import { uuidv7LowerBound, uuidv7ToMs } from "../../../util/uuidv7";
import { IMPROVE_ACCURACY_FLAG } from "./eventFlags";
import { childIdBounds, SECONDARY_ID_SKEW_MS } from "./idBounds";

export async function getEventByIdTs(id: string): Promise<EventRow | null> {
  const rows = await timescale.select().from(event).where(eq(event.id, id)).limit(1);
  return rows[0] ?? null;
}

// Single alert/inference by UUIDv7 PK (eq on the partition key locates the one chunk). Used by the
// share path to resolve the chosen image from Timescale instead of Elasticsearch.
export async function getAlertByIdTs(id: string): Promise<AlertRow | null> {
  const rows = await timescale.select().from(alert).where(eq(alert.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getInferenceByIdTs(id: string): Promise<InferenceRow | null> {
  const rows = await timescale.select().from(inference).where(eq(inference.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getAlertsForEvent(eventId: string): Promise<AlertRow[]> {
  const { lower, upper } = childIdBounds(eventId);
  return timescale
    .select()
    .from(alert)
    .where(and(eq(alert.eventId, eventId), between(alert.id, lower, upper)))
    .orderBy(desc(alert.id));
}

export async function getInferencesForEvent(eventId: string): Promise<InferenceRow[]> {
  const { lower, upper } = childIdBounds(eventId);
  return timescale
    .select()
    .from(inference)
    .where(and(eq(inference.eventId, eventId), between(inference.id, lower, upper)))
    .orderBy(desc(inference.id));
}

// Most-recent video clip for an event. video.id >= event.id always, so a lower id bound prunes
// earlier chunks; no upper bound is needed.
export async function getVideoForEvent(eventId: string): Promise<VideoRow | null> {
  const { lower } = childIdBounds(eventId);
  const rows = await timescale
    .select()
    .from(video)
    .where(and(eq(video.eventId, eventId), gte(video.id, lower)))
    .orderBy(desc(video.id))
    .limit(1);
  return rows[0] ?? null;
}

// Latest review row per alert (event_review is append-only; newest id wins).
export async function getLatestReviewByAlertIds(alertIds: string[]): Promise<Map<string, EventReviewRow>> {
  if (!alertIds.length) {
    return new Map();
  }
  // Reviews land after their alert; lower-bound the id range so TimescaleDB prunes earlier chunks
  // (mirrors getLatestImproveFlagsByIds and the list path's escalation join).
  const minMs = Math.min(...alertIds.map(uuidv7ToMs)) - SECONDARY_ID_SKEW_MS;
  const rows = await timescale
    .select()
    .from(eventReview)
    .where(
      and(
        eq(eventReview.reviewableType, ReviewableType.Alert),
        inArray(eventReview.reviewableId, alertIds),
        gte(eventReview.id, uuidv7LowerBound(minMs)),
      ),
    )
    .orderBy(desc(eventReview.id));
  const latest = new Map<string, EventReviewRow>();
  for (const row of rows) {
    if (!latest.has(row.reviewableId)) {
      latest.set(row.reviewableId, row);
    }
  }
  return latest;
}

// Latest improve-accuracy flag per flaggable id (alert or inference). event_flags is
// insert-to-flag/delete-to-unflag; newest id wins. Bounded only on the lower edge.
export async function getLatestImproveFlagsByIds(type: FlaggableType, ids: string[]): Promise<Map<string, EventFlagRow>> {
  if (!ids.length) {
    return new Map();
  }
  const minMs = Math.min(...ids.map(uuidv7ToMs)) - SECONDARY_ID_SKEW_MS;
  const rows = await timescale
    .select()
    .from(eventFlags)
    .where(
      and(
        eq(eventFlags.flaggableType, type),
        eq(eventFlags.flagType, IMPROVE_ACCURACY_FLAG),
        inArray(eventFlags.flaggableId, ids),
        gte(eventFlags.id, uuidv7LowerBound(minMs)),
      ),
    )
    .orderBy(desc(eventFlags.id));
  const latest = new Map<string, EventFlagRow>();
  for (const row of rows) {
    if (!latest.has(row.flaggableId)) {
      latest.set(row.flaggableId, row);
    }
  }
  return latest;
}
