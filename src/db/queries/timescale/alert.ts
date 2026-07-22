import { randomUUIDv7 } from "bun";

import { and, desc, eq, gt, gte, inArray, isNotNull, isNull, ne, notExists, notInArray, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { TERMINAL_AURA_STATUSES } from "@/aura/calloutStatus";
import { type AlertRow, alert, vmsAlertListColumns } from "@/db/schemas/timescale/alert";
import { escalatedAlerts } from "@/db/schemas/timescale/escalatedAlerts";
import { eventFlags, FlaggableType } from "@/db/schemas/timescale/eventFlags";
import { eventReview, ReviewableType } from "@/db/schemas/timescale/eventReview";
import { timescale } from "@/db/timescale";
import type { ModelId } from "@/models/common/modelId";
import { ReviewStatus } from "@/models/elastic/event";
import { logger } from "@/util/logger";
import { clamp } from "@/util/math";
import { ONE_DAY_MS, ONE_HOUR_MS } from "@/util/time";
import { uuidv7LowerBound, uuidv7ToMs } from "@/util/uuidv7";

import { getSensorNamesByIds } from "../sensors";
import { IMPROVE_ACCURACY_FLAG } from "./eventFlags";
import { ID_CLOCK_SKEW_MS } from "./idBounds";

const ESCALATED_LOOKBACK_DAYS = +(process.env.DA_ESCALATED_LOOKBACK_DAYS || 63);
const MAX_ESCALATED_LIMIT = 1000;

const UNREVIEWED_LOOKBACK_HOURS = +(process.env.DA_UNREVIEWED_LOOKBACK_HOURS || 48);
const MAX_UNREVIEWED_LIMIT = 1000;

export type EscalatedAlert = Pick<AlertRow, keyof ReturnType<typeof vmsAlertListColumns>> & {
  created: number;
  reviewStatus: "escalated";
  sensorHumanName: string | null;
  escalatedAt: number;
};

export type UnreviewedAlert = Pick<AlertRow, keyof ReturnType<typeof vmsAlertListColumns>> & {
  created: number;
  reviewStatus: "unreviewed";
  sensorHumanName: string | null;
};

// Atomically toggle suppress_flag and (when silencing) raise the improve-accuracy
// flag — mirrors the single-doc ES update so the two columns/rows can't diverge.
// If no alert row exists yet (cutover gap), the transaction is a no-op and we
// skip the flag insert so we don't leave an orphan row pointing at a missing alert.
export async function setAlertSuppressionAtomic(params: {
  alertId: string;
  suppressFlag: boolean;
  reason: string | undefined;
  userId: ModelId;
  username: string;
  flaggedAt: Date;
}): Promise<void> {
  await timescale.transaction(async tx => {
    const updated = await tx
      .update(alert)
      .set({ suppressFlag: params.suppressFlag })
      .where(eq(alert.id, params.alertId))
      .returning({ id: alert.id });
    if (updated.length === 0) {
      logger.warn("setAlertSuppressionAtomic: no Timescale alert row for alertId; skipping flag write", {
        alertId: params.alertId,
        suppressFlag: params.suppressFlag,
      });
      return;
    }
    if (params.suppressFlag) {
      await tx.insert(eventFlags).values({
        id: randomUUIDv7(),
        flaggableType: FlaggableType.Alert,
        flaggableId: params.alertId,
        flagType: IMPROVE_ACCURACY_FLAG,
        flagReason: params.reason ?? null,
        flaggedByUsername: params.username,
        flaggedByUserId: params.userId,
        flaggedAt: params.flaggedAt,
      });
    }
  });
}

// Mirror the ES aura-callout update into Timescale; the last_updated bump is the only signal the
// updated-feed (fetchUpdatedSince) has. No alert row yet (cutover gap) is a logged no-op.
export async function setAlertAuraCallout(params: { alertId: string; auraCalloutTag?: string; auraCalloutStatus?: string }): Promise<void> {
  const set: Partial<typeof alert.$inferInsert> = { lastUpdated: new Date() };
  if (params.auraCalloutTag !== undefined) {
    set.auraCalloutTag = params.auraCalloutTag;
  }
  if (params.auraCalloutStatus !== undefined) {
    set.auraCalloutStatus = params.auraCalloutStatus;
  }
  const updated = await timescale.update(alert).set(set).where(eq(alert.id, params.alertId)).returning({ id: alert.id });
  if (updated.length === 0) {
    logger.warn("setAlertAuraCallout: no Timescale alert row for alertId; skipping", { alertId: params.alertId });
  }
}

export type OpenAuraCallout = {
  id: string;
  auraCalloutTag: string;
  auraCalloutStatus: string | null;
  siteId: ModelId;
};

// Alerts with a live Aura callout (tag set, status not yet terminal). The tag filter rides the partial
// index ix_alert_aura_callout_tag_partial; the id bound keeps the scan in uncompressed chunks (7 days).
export async function getOpenAuraCallouts(lookbackMs: number): Promise<OpenAuraCallout[]> {
  const boundaryId = uuidv7LowerBound(Date.now() - lookbackMs);
  const rows = await timescale
    .select({
      id: alert.id,
      auraCalloutTag: alert.auraCalloutTag,
      auraCalloutStatus: alert.auraCalloutStatus,
      siteId: alert.siteId,
    })
    .from(alert)
    .where(
      and(
        isNotNull(alert.auraCalloutTag),
        gte(alert.id, boundaryId),
        or(isNull(alert.auraCalloutStatus), notInArray(alert.auraCalloutStatus, TERMINAL_AURA_STATUSES)),
      ),
    );
  // auraCalloutTag is non-null by the WHERE clause; narrow the type for callers.
  return rows as OpenAuraCallout[];
}

// Sensor names live in the config DB, not Timescale — look up only the ones a page references.
export async function buildSensorNameMap(rows: { sensorId: ModelId }[]): Promise<Map<ModelId, string>> {
  const sensorIds = [...new Set(rows.map(r => r.sensorId))];
  const sensorRows = await getSensorNamesByIds(sensorIds, true);
  return new Map(sensorRows.map((s): [ModelId, string] => [s.id, s.humanName]));
}

// Currently-escalated alerts for a set of sites, newest first. Drives off the small escalated_alerts
// table and laterals into the alert hypertable by PK one row at a time; a batched `id IN (...)` would
// decompress every in-window chunk instead. `id >= boundary` (ESCALATED_LOOKBACK_DAYS) bounds the probe.
export async function getEscalatedAlerts(siteIds: ModelId[], limit: number, startTime?: number): Promise<EscalatedAlert[]> {
  if (!siteIds.length) {
    return [];
  }

  const cappedLimit = clamp(Math.floor(limit), 1, MAX_ESCALATED_LIMIT);
  const sinceMs = startTime ?? Date.now() - ESCALATED_LOOKBACK_DAYS * ONE_DAY_MS;
  const boundaryId = uuidv7LowerBound(sinceMs);

  // Driver: currently-escalated rows for these sites, newest first.
  const ea = timescale
    .select({
      id: escalatedAlerts.id,
      reviewId: escalatedAlerts.reviewId,
      orgId: escalatedAlerts.orgId,
      siteId: escalatedAlerts.siteId,
      sensorId: escalatedAlerts.sensorId,
    })
    .from(escalatedAlerts)
    .where(and(inArray(escalatedAlerts.siteId, siteIds), gte(escalatedAlerts.id, boundaryId)))
    .orderBy(desc(escalatedAlerts.id))
    .limit(cappedLimit)
    .as("ea");

  // Lateral probe: the matching alert row by PK per driver row. ORDER BY + LIMIT 1 is a no-op on a
  // PK match but flips the planner to ChunkAppend with runtime chunk exclusion.
  const alertColumns = vmsAlertListColumns();
  const a = timescale
    .select(alertColumns)
    .from(alert)
    .where(
      and(
        eq(alert.id, ea.id),
        eq(alert.orgId, ea.orgId),
        eq(alert.siteId, ea.siteId),
        eq(alert.sensorId, ea.sensorId),
        gte(alert.id, boundaryId),
      ),
    )
    .orderBy(desc(alert.id))
    .limit(1)
    .as("a");

  const rows = await timescale
    .select({ ...a._.selectedFields, escalatedReviewId: ea.reviewId })
    .from(ea)
    .crossJoinLateral(a)
    .orderBy(desc(ea.id));

  const sensorNames = await buildSensorNameMap(rows);

  return rows.map(({ escalatedReviewId, ...alertRow }) => ({
    ...alertRow,
    // Fields the /vms/alerts list shape adds on top of the raw alert row.
    created: uuidv7ToMs(alertRow.id),
    reviewStatus: "escalated" as const,
    sensorHumanName: sensorNames.get(alertRow.sensorId) ?? null,
    escalatedAt: uuidv7ToMs(escalatedReviewId),
  }));
}

// Unreviewed alerts for a set of sites within the lookback window, newest first. No state table
// exists for the unreviewed set, so this drives off the alert hypertable via a NOT EXISTS anti-join
// (no actioned event_review row). The literal id lower bound (UNREVIEWED_LOOKBACK_HOURS) lets the
// planner prune chunks.
export async function getUnreviewedAlerts(siteIds: ModelId[], limit: number, startTime?: number): Promise<UnreviewedAlert[]> {
  if (!siteIds.length) {
    return [];
  }

  const cappedLimit = clamp(Math.floor(limit), 1, MAX_UNREVIEWED_LIMIT);
  const sinceMs = startTime ?? Date.now() - UNREVIEWED_LOOKBACK_HOURS * ONE_HOUR_MS;
  const boundaryId = uuidv7LowerBound(sinceMs);
  const reviewBoundaryId = uuidv7LowerBound(sinceMs - ID_CLOCK_SKEW_MS);

  const alertColumns = vmsAlertListColumns();
  const rows = await timescale
    .select(alertColumns)
    .from(alert)
    .where(
      and(
        inArray(alert.siteId, siteIds),
        gte(alert.id, boundaryId),
        notExists(
          timescale
            .select({ one: sql`1` })
            .from(eventReview)
            .where(
              and(
                eq(eventReview.reviewableType, ReviewableType.Alert),
                eq(eventReview.reviewableId, alert.id),
                ne(eventReview.reviewStatus, ReviewStatus.Unreviewed),
                gte(eventReview.id, reviewBoundaryId),
              ),
            ),
        ),
      ),
    )
    .orderBy(desc(alert.id))
    .limit(cappedLimit);

  const sensorNames = await buildSensorNameMap(rows);

  return rows.map(alertRow => ({
    ...alertRow,
    // Fields the /vms/alerts list shape adds on top of the raw alert row.
    created: uuidv7ToMs(alertRow.id),
    reviewStatus: "unreviewed" as const,
    sensorHumanName: sensorNames.get(alertRow.sensorId) ?? null,
  }));
}

// Actor behind an event_review row: the last review_logs entry's user, not review_user_id. Appended
// rows (e.g. Aura status logs) carry the previous reviewer's id forward for the detail read, which
// would misattribute system changes to that reviewer. Falls back to review_user_id for log-less rows.
const reviewActorUserId = () =>
  sql<number | null>`case when jsonb_array_length(${eventReview.reviewLogs}) > 0
    then (${eventReview.reviewLogs} -> -1 ->> 'logUserId')::int
    else ${eventReview.reviewUserId} end`;

// The stream-payload columns plus the dedup-only fields. Column types are derived from the alert schema.
// lastUpdatedBy is the user behind the change when one is recorded (reviewer/flagger); null otherwise.
export type AlertChangeRow = Pick<AlertRow, keyof ReturnType<typeof vmsAlertListColumns> | "lastUpdated"> & {
  reviewId: string | null;
  reviewStatus: string | null;
  flagId: string | null;
  lastUpdatedBy: number | null;
};

// Which kind of change a row represents, derived from its fields (not stored). For the poll-log breakdown.
export enum ChangeFeed {
  Created = "created",
  Reviewed = "reviewed",
  Flagged = "flagged",
  Updated = "updated",
}

// A never-updated alert has last_updated NULL (partial-index invariant), so no review/flag/lastUpdated
// means freshly created. Flag and review ids take precedence over a bare last_updated bump.
export function classifyFeed(row: AlertChangeRow): ChangeFeed {
  if (row.flagId) {
    return ChangeFeed.Flagged;
  }
  if (row.reviewId) {
    return ChangeFeed.Reviewed;
  }
  if (row.lastUpdated) {
    return ChangeFeed.Updated;
  }
  return ChangeFeed.Created;
}

// Optional site filter shared by the change feeds: undefined (poller, fleet-wide) adds no
// condition; a list narrows each feed's alert scan/probe to those sites in SQL.
const siteScope = (siteIds?: ModelId[]) => (siteIds?.length ? inArray(alert.siteId, siteIds) : undefined);

// Latest review for the correlated alert, as a one-row lateral shared by the change feeds. `idBound`
// keeps the event_review probe chunk-pruned: a window constant or a correlated alert-id column.
const latestReviewFor = (reviewableId: AnyPgColumn, idBound: AnyPgColumn | string) =>
  timescale
    .select({ id: eventReview.id, reviewStatus: eventReview.reviewStatus, reviewUserId: reviewActorUserId().as("review_user_id") })
    .from(eventReview)
    .where(
      and(eq(eventReview.reviewableType, ReviewableType.Alert), eq(eventReview.reviewableId, reviewableId), gte(eventReview.id, idBound)),
    )
    .orderBy(desc(eventReview.id))
    .limit(1)
    .as("r");

// Created feed: alerts created since `since` (id >= sinceBound prunes chunks). Carries the latest
// review so an already-reviewed alert never streams as unreviewed. `reviewBound` is sinceBound widened
// by ID_CLOCK_SKEW_MS — in-window alerts can only have reviews at/after their creation.
async function fetchCreatedSince(sinceBound: string, reviewBound: string, siteIds?: ModelId[]): Promise<AlertChangeRow[]> {
  const r = latestReviewFor(alert.id, reviewBound);

  const rows = await timescale
    .select({
      ...vmsAlertListColumns(),
      lastUpdated: alert.lastUpdated,
      reviewId: r.id,
      reviewStatus: r.reviewStatus,
      reviewUserId: r.reviewUserId,
    })
    .from(alert)
    .leftJoinLateral(r, sql`true`)
    .where(and(gte(alert.id, sinceBound), siteScope(siteIds)));

  return rows.map(({ reviewUserId, ...row }) => ({ ...row, flagId: null, lastUpdatedBy: reviewUserId }));
}

// Reviewed feed: alerts reviewed since `since`. Drives off the recent event_review slice, probing the
// alert by PK (bounded to the last 24h via backBound), and carries the triggering review's id/status.
async function fetchReviewedSince(sinceBound: string, backBound: string, siteIds?: ModelId[]): Promise<AlertChangeRow[]> {
  const a = timescale
    .select({ ...vmsAlertListColumns(), lastUpdated: alert.lastUpdated })
    .from(alert)
    .where(and(eq(alert.id, eventReview.reviewableId), gte(alert.id, backBound), siteScope(siteIds)))
    .as("a");

  const rows = await timescale
    .select({
      ...a._.selectedFields,
      reviewId: eventReview.id,
      reviewStatus: eventReview.reviewStatus,
      reviewUserId: reviewActorUserId().as("review_user_id"),
    })
    .from(eventReview)
    .crossJoinLateral(a)
    .where(and(eq(eventReview.reviewableType, ReviewableType.Alert), gte(eventReview.id, sinceBound)));

  return rows.map(({ reviewUserId, ...row }) => ({ ...row, flagId: null, lastUpdatedBy: reviewUserId }));
}

// Flagged feed: alerts flagged since `since`. Drives off the recent event_flags slice, probing the
// alert by PK (bounded to the last 24h via backBound)
async function fetchFlaggedSince(sinceBound: string, backBound: string, siteIds?: ModelId[]): Promise<AlertChangeRow[]> {
  const a = timescale
    .select({ ...vmsAlertListColumns(), lastUpdated: alert.lastUpdated })
    .from(alert)
    .where(and(eq(alert.id, eventFlags.flaggableId), gte(alert.id, backBound), siteScope(siteIds)))
    .as("a");

  // Bounded at the alert's own id — reviews land after their alert, so this keeps the probe tight.
  const r = latestReviewFor(eventFlags.flaggableId, eventFlags.flaggableId);

  const rows = await timescale
    .select({
      ...a._.selectedFields,
      reviewId: r.id,
      reviewStatus: r.reviewStatus,
      flagId: eventFlags.id,
      flaggedByUserId: eventFlags.flaggedByUserId,
    })
    .from(eventFlags)
    .crossJoinLateral(a)
    .leftJoinLateral(r, sql`true`)
    .where(and(eq(eventFlags.flaggableType, FlaggableType.Alert), gte(eventFlags.id, sinceBound)));

  return rows.map(({ flaggedByUserId, ...row }) => ({ ...row, lastUpdatedBy: flaggedByUserId }));
}

// Updated feed: alerts whose row changed since `since` found via the last_updated partial index.
// Bounded to the last 24h (id >= backBound) so chunk pruning still applies
// the last_updated filter alone wouldn't prune (it's not the partition column).
async function fetchUpdatedSince(since: Date, backBound: string, siteIds?: ModelId[]): Promise<AlertChangeRow[]> {
  const r = latestReviewFor(alert.id, backBound);

  const rows = await timescale
    .select({
      ...vmsAlertListColumns(),
      lastUpdated: alert.lastUpdated,
      reviewId: r.id,
      reviewStatus: r.reviewStatus,
      reviewUserId: r.reviewUserId,
    })
    .from(alert)
    .leftJoinLateral(r, sql`true`)
    .where(and(gt(alert.lastUpdated, since), gte(alert.id, backBound), siteScope(siteIds)));

  // The alert row carries no actor for a column bump; attribute to its latest review instead (e.g. an
  // aura update logs a review carrying the acting user). Null when the alert has no review yet.
  return rows.map(({ reviewUserId, ...row }) => ({ ...row, flagId: null, lastUpdatedBy: reviewUserId }));
}

// Every alert created, reviewed, flagged, or updated since `since`: four id-bounded feeds (each per-feed
// comment covers its own source/bounds) merged by alert id. `siteIds` narrows the feeds in SQL —
// omit for the fleet-wide poller, pass a scope for per-client catch-up requests.
export async function fetchAlertChangesSince(since: Date, siteIds?: ModelId[]): Promise<AlertChangeRow[]> {
  const sinceMs = since.getTime();
  const sinceBound = uuidv7LowerBound(sinceMs);
  const backBound = uuidv7LowerBound(Date.now() - ONE_DAY_MS);
  const reviewBound = uuidv7LowerBound(sinceMs - ID_CLOCK_SKEW_MS);
  // All feeds share the poll-window lower bound; `since` is already widened by OVERLAP_WINDOW_MS in the
  // poller.
  const [created, reviewed, flagged, updated] = await Promise.all([
    fetchCreatedSince(sinceBound, reviewBound, siteIds),
    fetchReviewedSince(sinceBound, backBound, siteIds),
    fetchFlaggedSince(sinceBound, backBound, siteIds),
    fetchUpdatedSince(since, backBound, siteIds),
  ]);
  return mergeFeeds(created, reviewed, flagged, updated);
}

// A row's "activity" timestamp (epoch ms): the newest of its review id, flag id, and last_updated.
// review/flag ids are UUIDv7s, so their embedded ms is directly comparable to last_updated's getTime() —
// avoids comparing two different id spaces as strings. A bare created-feed row carries none (0), so any
// reviewed/flagged/updated row for the same alert outranks it.
function activityKey(row: AlertChangeRow): number {
  return Math.max(row.reviewId ? uuidv7ToMs(row.reviewId) : 0, row.flagId ? uuidv7ToMs(row.flagId) : 0, row.lastUpdated?.getTime() ?? 0);
}

// Merge the feeds by alert id, keeping the row with the greatest activityKey — so an alert created and
// reviewed/flagged in the same window streams with its real status, not "unreviewed". Keys tie when two
// feeds surface the same alert off the same last_updated bump; prefer the review-carrying row so the
// alert's status can't regress to unreviewed on a coin flip of feed order.
export function mergeFeeds(...sources: AlertChangeRow[][]): AlertChangeRow[] {
  const byId = new Map<string, AlertChangeRow>();
  for (const source of sources) {
    for (const row of source) {
      const existing = byId.get(row.id);
      if (!existing) {
        byId.set(row.id, row);
        continue;
      }
      const key = activityKey(row);
      const existingKey = activityKey(existing);
      if (key > existingKey || (key === existingKey && row.reviewId && !existing.reviewId)) {
        byId.set(row.id, row);
      }
    }
  }
  return [...byId.values()];
}
