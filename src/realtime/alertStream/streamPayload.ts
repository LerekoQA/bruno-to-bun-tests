import type { AlertChangeRow } from "../../db/queries/timescale/alert";
import { ReviewStatus } from "../../models/elastic/event";
import type { StreamAlertRow } from "../../models/realtime/alert.model";
import { uuidv7ToMs } from "../../util/uuidv7";

// Project a merged change row into the stream payload: derive `created` from the id, default a missing
// review status to "unreviewed", drop the dedup-only fields (reviewId/flagId), and carry lastUpdatedBy
// (who) and lastUpdatedAt (when, as epoch ms) only when recorded.
export function toStreamAlertRow(row: AlertChangeRow): StreamAlertRow {
  const { lastUpdated, reviewId, flagId, reviewStatus, lastUpdatedBy, ...rest } = row;
  return {
    ...rest,
    created: uuidv7ToMs(row.id),
    reviewStatus: reviewStatus ?? ReviewStatus.Unreviewed,
    ...(lastUpdatedBy != null && { lastUpdatedBy }),
    ...(lastUpdated != null && { lastUpdatedAt: lastUpdated.getTime() }),
  };
}

// Dedup key capturing the alert state plus its latest review/flag: the same triple collides (dropped),
// any new update/review/flag yields a fresh key (pushed).
export function dedupKey(row: AlertChangeRow): string {
  return `seen:${row.id}:${row.lastUpdated?.getTime() ?? 0}:${row.reviewId ?? ""}:${row.flagId ?? ""}`;
}
