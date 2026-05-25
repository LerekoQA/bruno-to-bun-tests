import { randomUUIDv7 } from "bun";

import type { ModelId } from "../../../models/common/modelId";
import { eventReview } from "../../schemas/timescale/eventReview";
import { timescale } from "../../timescale";

export interface ReviewLogEntry {
  entryType: string;
  content?: string;
  // ES-sourced entries are epoch-ms; freshly appended entries are ISO strings.
  created: string | number;
  logUserId?: ModelId;
  logUsername?: string;
  reviewStatus?: string;
}

// Each row carries the full mirrored review_logs array so the latest row
// for an alert is self-contained.
export async function insertReview(params: {
  alertId: string;
  reviewStatus: string;
  reviewUserId: ModelId;
  reviewUsername: string;
  reviewTimestamp: Date;
  reviewLogs: ReviewLogEntry[];
}): Promise<void> {
  await timescale.insert(eventReview).values({
    id: randomUUIDv7(),
    reviewableType: "alert",
    reviewableId: params.alertId,
    reviewStatus: params.reviewStatus,
    reviewUserId: params.reviewUserId,
    reviewUsername: params.reviewUsername,
    reviewTimestamp: params.reviewTimestamp,
    reviewLogs: params.reviewLogs,
  });
}
