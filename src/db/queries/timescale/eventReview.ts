import { randomUUIDv7 } from "bun";
import { inArray, sql } from "drizzle-orm";

import type { ModelId } from "../../../models/common/modelId";
import { ReviewStatus } from "../../../models/elastic/event";
import { escalatedAlerts } from "../../schemas/timescale/escalatedAlerts";
import { eventReview, ReviewableType } from "../../schemas/timescale/eventReview";
import { timescale } from "../../timescale";
import { getLatestReviewByAlertIds } from "./eventDetail";

export interface ReviewLogEntry {
  entryType: string;
  content?: string;
  // ES-sourced entries are epoch-ms; freshly appended entries are ISO strings.
  created: string | number;
  logUserId?: ModelId | null;
  logUsername?: string;
  reviewStatus?: string;
}

// Inserts one event_review row per alert and maintains escalated_alerts in the same transaction:
// the "escalated" status upserts each row, any other status removes it.
export async function insertReviews(params: {
  reviews: {
    alertId: string;
    orgId: ModelId;
    siteId: ModelId;
    sensorId: ModelId;
    reviewLogs: ReviewLogEntry[];
  }[];
  reviewStatus: string;
  reviewUserId: ModelId;
  reviewUsername: string;
  reviewTimestamp: Date;
}): Promise<void> {
  if (!params.reviews.length) {
    return;
  }
  const rows = params.reviews.map(r => ({ ...r, reviewId: randomUUIDv7() }));

  await timescale.transaction(async tx => {
    await tx.insert(eventReview).values(
      rows.map(r => ({
        id: r.reviewId,
        reviewableType: "alert",
        reviewableId: r.alertId,
        reviewStatus: params.reviewStatus,
        reviewUserId: params.reviewUserId,
        reviewUsername: params.reviewUsername,
        reviewTimestamp: params.reviewTimestamp,
        reviewLogs: r.reviewLogs,
      })),
    );

    if (params.reviewStatus === ReviewStatus.Escalated) {
      // Re-escalation refreshes review_id to the latest insert.
      await tx
        .insert(escalatedAlerts)
        .values(rows.map(r => ({ id: r.alertId, reviewId: r.reviewId, orgId: r.orgId, siteId: r.siteId, sensorId: r.sensorId })))
        .onConflictDoUpdate({ target: escalatedAlerts.id, set: { reviewId: sql`excluded.review_id` } });
    } else {
      await tx.delete(escalatedAlerts).where(
        inArray(
          escalatedAlerts.id,
          rows.map(r => r.alertId),
        ),
      );
    }
  });
}

// Append an informational log entry (e.g. an Aura status change) without changing review state. The
// detail read surfaces only the latest row's logs, so carry the latest row's status/reviewer forward
// and append; escalated_alerts is left alone.
export async function appendAlertReviewLog(params: { alertId: string; entry: ReviewLogEntry }): Promise<void> {
  const latest = (await getLatestReviewByAlertIds([params.alertId])).get(params.alertId);
  const reviewLogs = [...((latest?.reviewLogs as ReviewLogEntry[] | null) ?? []), params.entry];

  await timescale.insert(eventReview).values({
    id: randomUUIDv7(),
    reviewableType: ReviewableType.Alert,
    reviewableId: params.alertId,
    reviewStatus: latest?.reviewStatus ?? null,
    reviewUserId: latest?.reviewUserId ?? null,
    reviewUsername: latest?.reviewUsername ?? null,
    reviewTimestamp: latest?.reviewTimestamp ?? null,
    reviewLogs,
  });
}
