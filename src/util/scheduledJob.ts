import * as Sentry from "@sentry/bun";

import { getActiveHostnameCountSnapshotsBySubOrg } from "../db/queries/dyndnsConfigQueries";
import { insertUsageSnapshots } from "../db/queries/usageSnapshotQueries";
import { logger as baseLogger } from "./logger";

const logger = baseLogger.child({ label: "SNAPSHOT-JOB" });

export function startSnapshotJob() {
  Bun.cron("0 0 1 * *", async () => {
    logger.info("Starting monthly usage snapshot...");
    try {
      const snapshotData = await getActiveHostnameCountSnapshotsBySubOrg();

      if (snapshotData.length === 0) {
        logger.warn("No active hostnames found for any sub-organization.");
        return;
      }

      logger.info("Retrieved active hostnames.", { data: snapshotData });

      const now = new Date();
      const periodStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const periodEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);

      const rows = toUsageSnapshotRows(snapshotData, periodStart, periodEnd);
      await insertUsageSnapshots(rows, periodStart, periodEnd);
      logger.info("Monthly usage snapshot completed");
    } catch (err) {
      logger.error("Monthly usage snapshot failed", { err });
      Sentry.captureException(err);
    }
  });

  logger.info("Scheduled monthly usage snapshot job");
}

function toUsageSnapshotRows(
  counts: { clientSubOrgId: number; clientSubOrgName: string; activeHostnameCount: number }[],
  periodStart: Date,
  periodEnd: Date,
) {
  return counts.map(({ clientSubOrgId, activeHostnameCount }) => ({
    clientSubOrgId,
    activeHostnameCount,
    periodStart,
    periodEnd,
  }));
}
