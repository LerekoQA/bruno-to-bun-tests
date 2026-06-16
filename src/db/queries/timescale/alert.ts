import { randomUUIDv7 } from "bun";
import { and, desc, eq, gte, inArray, ne, notExists, sql } from "drizzle-orm";

import type { ModelId } from "../../../models/common/modelId";
import { ReviewStatus } from "../../../models/elastic/event";
import { logger } from "../../../util/logger";
import { clamp } from "../../../util/math";
import { FIVE_MINUTES_MS, ONE_DAY_MS, ONE_HOUR_MS } from "../../../util/time";
import { uuidv7LowerBound, uuidv7ToMs } from "../../../util/uuidv7";
import { type AlertRow, alert, vmsAlertListColumns } from "../../schemas/timescale/alert";
import { escalatedAlerts } from "../../schemas/timescale/escalatedAlerts";
import { eventFlags, FlaggableType } from "../../schemas/timescale/eventFlags";
import { eventReview, ReviewableType } from "../../schemas/timescale/eventReview";
import { timescale } from "../../timescale";
import { getSensorNamesByIds } from "../sensors";
import { IMPROVE_ACCURACY_FLAG } from "./eventFlags";

const ESCALATED_LOOKBACK_DAYS = +(process.env.DA_ESCALATED_LOOKBACK_DAYS || 63);
const MAX_ESCALATED_LIMIT = 1000;

const UNREVIEWED_LOOKBACK_HOURS = +(process.env.DA_UNREVIEWED_LOOKBACK_HOURS || 48);
const MAX_UNREVIEWED_LIMIT = 1000;

// Reviews can land slightly after their alert; widen the review-id lower bound by this margin so
// chunk pruning never drops a genuine review of an in-window alert.
const REVIEW_ID_SKEW_MS = FIVE_MINUTES_MS;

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

// Sensor names live in the config DB, not Timescale — look up only the ones a page references.
async function buildSensorNameMap(rows: { sensorId: ModelId }[]) {
  const sensorIds = [...new Set(rows.map(r => r.sensorId))];
  const sensorRows = await getSensorNamesByIds(sensorIds, true);
  return new Map(sensorRows.map((s): [ModelId, string] => [s.id, s.humanName]));
}

// Currently-escalated alerts for a set of sites, newest first. Drives off the small escalated_alerts
// table and laterals into the alert hypertable by PK one row at a time; a batched `id IN (...)` would
// decompress every in-window chunk instead. `id >= boundary` (ESCALATED_LOOKBACK_DAYS) bounds the probe.
export async function getEscalatedAlerts(siteIds: ModelId[], limit: number): Promise<EscalatedAlert[]> {
  if (!siteIds.length) {
    return [];
  }

  const cappedLimit = clamp(Math.floor(limit), 1, MAX_ESCALATED_LIMIT);
  const boundaryId = uuidv7LowerBound(Date.now() - ESCALATED_LOOKBACK_DAYS * ONE_DAY_MS);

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

  // Lateral probe: the matching alert row, fetched by PK one driver row at a time.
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
export async function getUnreviewedAlerts(siteIds: ModelId[], limit: number): Promise<UnreviewedAlert[]> {
  if (!siteIds.length) {
    return [];
  }

  const cappedLimit = clamp(Math.floor(limit), 1, MAX_UNREVIEWED_LIMIT);
  const sinceMs = Date.now() - UNREVIEWED_LOOKBACK_HOURS * ONE_HOUR_MS;
  const boundaryId = uuidv7LowerBound(sinceMs);
  const reviewBoundaryId = uuidv7LowerBound(sinceMs - REVIEW_ID_SKEW_MS);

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
