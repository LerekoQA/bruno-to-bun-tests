import { APPEND_REVIEW_LOG_PAINLESS } from "../constants/elastic";
import { appendAlertReviewLog, type ReviewLogEntry } from "../db/queries/timescale/eventReview";
import { elasticClient } from "../elastic";
import type { ModelId } from "../models/common/modelId";
import type { Alert } from "../models/elastic/alert";
import { convertCase } from "./cases";
import { logger as baseLogger } from "./logger";
import { isUuidV7 } from "./uuidv7";

const logger = baseLogger.child({ label: "ALERT-REVIEW-LOG" });

// Mirrors V1: queuing an export appends an informational entry only; review_status is untouched.
// Timescale is the primary write; ES is a best-effort mirror during cutover.
export async function logAlertExportQueued(alert: Alert, source: "email" | "telegram", userId: ModelId, username: string): Promise<void> {
  const entry: ReviewLogEntry = {
    entryType: "export",
    content: `alert queued for ${source} export`,
    created: new Date().toISOString(),
    logUserId: userId,
    logUsername: username,
    reviewStatus: alert.reviewStatus,
  };

  if (isUuidV7(alert.id)) {
    await appendAlertReviewLog({ alertId: alert.id, entry });
  } else {
    logger.warn("Skipping Timescale write: alert.id is not a UUIDv7", { alertId: alert.id, trackId: alert.trackId });
  }

  elasticClient
    .update({
      index: alert.index,
      id: alert.id,
      refresh: false,
      script: {
        lang: "painless",
        source: APPEND_REVIEW_LOG_PAINLESS,
        params: { entry: convertCase(entry, false) },
      },
    })
    .catch((err: unknown) => {
      logger.error("Elasticsearch mirror write failed (alert export log)", err);
    });
}
