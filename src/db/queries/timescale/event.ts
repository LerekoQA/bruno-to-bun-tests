import { and, arrayOverlaps, asc, between, count, desc, eq, exists, gte, inArray, isNull, lt, or, type SQL, sql } from "drizzle-orm";

import type { ModelId } from "../../../models/common/modelId";
import { ReviewStatus } from "../../../models/elastic/event";
import { uuidv7LowerBound, uuidv7ToMs, uuidv7UpperBound } from "../../../util/uuidv7";
import { alert } from "../../schemas/timescale/alert";
import { event, type EventRow } from "../../schemas/timescale/event";
import { eventFlags, FlaggableType } from "../../schemas/timescale/eventFlags";
import { eventReview, ReviewableType } from "../../schemas/timescale/eventReview";
import { inference } from "../../schemas/timescale/inference";
import { timescale } from "../../timescale";
import { IMPROVE_ACCURACY_FLAG } from "./eventFlags";
import { CHILD_ID_LEEWAY_MS, SECONDARY_ID_SKEW_MS } from "./idBounds";
import { SortOrder } from "../../../models/common/sort";

export type ListEventsParams = {
  orgIds?: ModelId[];
  siteIds?: ModelId[];
  sensorIds?: ModelId[];
  alertConfigTypes?: string[];
  alertTypes?: string[];
  flagged?: boolean;
  silenced?: boolean;
  unsilenced?: boolean;
  escalated?: boolean;
  alert?: boolean;
  startTime: number;
  endTime: number;
  cursorId?: string;
  limit: number;
  order?: SortOrder;
};

// Upper bound on the event count. An exact count(*) over a wide window must visit every
// matching row (and decompress compressed chunks); capping lets the planner stop early.
export const COUNT_CAP = process.env.DA_TIMESCALE_EVENT_COUNT_CAP ? Number(process.env.DA_TIMESCALE_EVENT_COUNT_CAP) : 1000;

export type AlertListRow = {
  eventId: string;
  id: string;
  classLabel: string | null;
  message: string | null;
  shortMessage: string | null;
  alertType: string | null;
  reasonForFlag: string | null;
  improveAccuracyFlag: boolean;
  improveAccuracyUsername: string | null;
  improveAccuracyTimestamp: Date | null;
};

// Filters the event list (entity, time, and alert/flag/review predicates). Time window and cursor
// are expressed as UUIDv7 `id` bounds so TimescaleDB prunes chunks. Returns one extra row (limit + 1)
// to detect a next page.
export async function listEvents(
  params: ListEventsParams,
): Promise<{ rows: EventRow[]; totalEvents: number; totalEventsCapped: boolean; nextCursorId: string | undefined }> {
  // Every WHERE predicate that defines the full matching set (entity, time window, and the
  // alert/flag/review semi-joins below). pageConditions = these + the cursor; the split lets the
  // cursor narrow only the page while totalEvents counts the whole window.
  const filterConditions: (SQL | undefined)[] = [between(event.id, uuidv7LowerBound(params.startTime), uuidv7UpperBound(params.endTime))];
  if (params.orgIds) {
    filterConditions.push(inArray(event.orgId, params.orgIds));
  }
  if (params.siteIds?.length) {
    filterConditions.push(inArray(event.siteId, params.siteIds));
  }
  if (params.sensorIds?.length) {
    filterConditions.push(inArray(event.sensorId, params.sensorIds));
  }
  if (params.alert !== undefined) {
    filterConditions.push(eq(event.alert, params.alert));
  }
  // Bounds for the joins: alert/inferences are created roughly at the same time as events, but
  // flags/reviews can land later (lower bound only).
  const childLower = uuidv7LowerBound(params.startTime - CHILD_ID_LEEWAY_MS);
  const childUpper = uuidv7UpperBound(params.endTime + CHILD_ID_LEEWAY_MS);
  const secondaryLower = uuidv7LowerBound(params.startTime - SECONDARY_ID_SKEW_MS);

  // Empty filter arrays mean "no filter"; collapse them to undefined once so a single truthiness
  // check both gates each predicate and narrows the array to string[] for the builders below.
  const alertTypes = params.alertTypes?.length ? params.alertTypes : undefined;
  const alertConfigTypes = params.alertConfigTypes?.length ? params.alertConfigTypes : undefined;

  // ES routes alertType + silenced/unsilenced/escalated (and flagged+alertType) through one alert
  // `bool` — a SINGLE alert must satisfy all of them, with alert_config_type matched per-alert.
  // Entity/time-only queries (and flagged without alertType) match alertConfigTypes at the event level.
  const throughAlerts = !!alertTypes || !!params.silenced || !!params.unsilenced || !!params.escalated;

  if (alertConfigTypes && !throughAlerts) {
    filterConditions.push(arrayOverlaps(event.alertConfigTypes, alertConfigTypes));
  }

  // "Event has an alert matching X" as an EXISTS semi-join (not a row-multiplying JOIN), so the event
  // stays the unit (id cursor + capped count unchanged); the alert.id bound prunes chunks.
  const alertExists = (...conditions: (SQL | undefined)[]) =>
    exists(
      timescale
        .select({ one: sql`1` })
        .from(alert)
        .where(and(eq(alert.eventId, event.id), between(alert.id, childLower, childUpper), ...conditions)),
    );

  // Accumulate the predicates that must hold for ONE shared alert, then emit a single semi-join — so
  // the alert that is (e.g.) escalated is the same one that matches the alertType, matching ES.
  const alertConditions: (SQL | undefined)[] = [];
  if (alertTypes) {
    alertConditions.push(inArray(alert.alertType, alertTypes));
  }
  if (throughAlerts && alertConfigTypes) {
    alertConditions.push(inArray(alert.alertConfigType, alertConfigTypes));
  }
  if (params.silenced) {
    // Suppressed alert (served by partial index ix_alert_suppress_flag_partial).
    alertConditions.push(eq(alert.suppressFlag, true));
  }
  if (params.unsilenced) {
    // Mirrors ES `mustNot suppress_flag:true` (false OR missing), so NULL must match —
    // or(isNull, eq(false)), not ne(...,true) which drops NULL.
    alertConditions.push(or(isNull(alert.suppressFlag), eq(alert.suppressFlag, false)));
  }
  if (params.escalated) {
    // Alert *ever* escalated (existence by product intent). escalate_all is never persisted — see ReviewStatus.
    alertConditions.push(
      exists(
        timescale
          .select({ one: sql`1` })
          .from(eventReview)
          .where(
            and(
              eq(eventReview.reviewableType, ReviewableType.Alert),
              eq(eventReview.reviewableId, alert.id),
              eq(eventReview.reviewStatus, ReviewStatus.Escalated),
              gte(eventReview.id, secondaryLower),
            ),
          ),
      ),
    );
  }
  if (params.flagged && alertTypes) {
    // Flagged + alertType: ES requires the same alert to be both flagged and of the type (alert-only).
    alertConditions.push(
      exists(
        timescale
          .select({ one: sql`1` })
          .from(eventFlags)
          .where(
            and(
              eq(eventFlags.flaggableType, FlaggableType.Alert),
              eq(eventFlags.flaggableId, alert.id),
              eq(eventFlags.flagType, IMPROVE_ACCURACY_FLAG),
              gte(eventFlags.id, secondaryLower),
            ),
          ),
      ),
    );
  }
  if (alertConditions.length) {
    filterConditions.push(alertExists(...alertConditions));
  }

  if (params.flagged && !alertTypes) {
    // Flagged without alertType: the flag can be on an alert OR an inference (ES searches both
    // indices); alertConfigTypes, if any, was applied at the event level above.
    const flaggedVia = (child: typeof alert | typeof inference, flaggableType: FlaggableType) =>
      exists(
        timescale
          .select({ one: sql`1` })
          .from(child)
          .innerJoin(
            eventFlags,
            and(
              eq(eventFlags.flaggableType, flaggableType),
              eq(eventFlags.flaggableId, child.id),
              eq(eventFlags.flagType, IMPROVE_ACCURACY_FLAG),
              gte(eventFlags.id, secondaryLower),
            ),
          )
          .where(and(eq(child.eventId, event.id), between(child.id, childLower, childUpper))),
      );
    filterConditions.push(or(flaggedVia(alert, FlaggableType.Alert), flaggedVia(inference, FlaggableType.Inference)));
  }

  // Cursor narrows the page query only — totalEvents counts the whole window.
  const pageConditions = params.cursorId ? [...filterConditions, lt(event.id, params.cursorId)] : filterConditions;

  // Count at most COUNT_CAP + 1 matching rows so a wide window can't trigger a full scan.
  // We have to use a `SELECT` here instead of `COUNT` so that we can apply the acual limit
  const cappedCount = timescale
    .select({ one: sql<number>`1` })
    .from(event)
    .where(and(...filterConditions))
    .limit(COUNT_CAP + 1)
    .as("capped_count");

  const [rows, totalRows] = await Promise.all([
    timescale
      .select()
      .from(event)
      .where(and(...pageConditions))
      .orderBy(params.order === SortOrder.Asc ? asc(event.id) : desc(event.id))
      .limit(params.limit + 1),
    timescale.select({ value: count() }).from(cappedCount),
  ]);

  // next cursor is just the last entry in the page
  let nextCursorId: string | undefined;
  if (rows.length > params.limit) {
    // remove the last entry before returing, since we searched for limit + 1
    rows.pop();
    nextCursorId = rows[rows.length - 1]?.id;
  }

  // count() ran with LIMIT COUNT_CAP + 1, so a value above COUNT_CAP means "more than COUNT_CAP".
  const rawCount = totalRows[0]?.value ?? rows.length;
  const totalEventsCapped = rawCount > COUNT_CAP;
  return { rows, totalEvents: totalEventsCapped ? COUNT_CAP : rawCount, totalEventsCapped, nextCursorId };
}

// Attached alerts for a page of events, keyed by `alert.event_id`. The id bounds (derived from
// the page's event-id span) prune the alert hypertable's chunks.
export async function getAlertsByEventIds(
  eventIds: string[],
  bounds: { minId: string; maxId: string },
): Promise<Map<string, AlertListRow[]>> {
  if (!eventIds.length) {
    return new Map<string, AlertListRow[]>();
  }

  const lower = uuidv7LowerBound(uuidv7ToMs(bounds.minId) - CHILD_ID_LEEWAY_MS);
  const upper = uuidv7UpperBound(uuidv7ToMs(bounds.maxId) + CHILD_ID_LEEWAY_MS);

  // The alert's most-recent improve-accuracy flag row (in event_flags, same DB; insert=flag,
  // delete=unflag). LIMIT 1 so duplicate flag rows don't multiply alerts (duplicates can occur —
  // see eventFlags schema). Flag rows always have id >= alert.id, so that bound prunes the
  // event_flags hypertable's chunks. Joined LATERAL so a single scan yields the boolean (row
  // present?), its reason, and the who/when attribution; the reason is independently nullable, so
  // it can't stand in for the boolean.
  const latestFlag = timescale
    .select({
      id: eventFlags.id,
      reason: eventFlags.flagReason,
      username: eventFlags.flaggedByUsername,
      flaggedAt: eventFlags.flaggedAt,
    })
    .from(eventFlags)
    .where(
      and(
        eq(eventFlags.flaggableType, FlaggableType.Alert),
        eq(eventFlags.flaggableId, alert.id),
        eq(eventFlags.flagType, IMPROVE_ACCURACY_FLAG),
        gte(eventFlags.id, alert.id),
      ),
    )
    .orderBy(desc(eventFlags.id))
    .limit(1)
    .as("latest_flag");

  const rows = await timescale
    .select({
      eventId: alert.eventId,
      id: alert.id,
      classLabel: alert.classLabel,
      message: alert.message,
      shortMessage: alert.shortMessage,
      alertType: alert.alertType,
      reasonForFlag: latestFlag.reason,
      improveAccuracyFlag: sql<boolean>`${latestFlag.id} IS NOT NULL`,
      improveAccuracyUsername: latestFlag.username,
      improveAccuracyTimestamp: latestFlag.flaggedAt,
    })
    .from(alert)
    .leftJoinLateral(latestFlag, sql`true`)
    .where(and(between(alert.id, lower, upper), inArray(alert.eventId, eventIds)));

  return Map.groupBy(rows, row => row.eventId);
}
