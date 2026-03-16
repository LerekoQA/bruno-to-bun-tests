import { fetchAlertsSince } from "../elastic/alert";
import { logger as baseLogger } from "../util/logger";
import { OVERLAP_WINDOW_MS, POLL_INTERVAL_MS } from "./config";
import { pushAlerts } from "./pushAlerts";

const logger = baseLogger.child({ label: "ALERT-POLLER" });

export function startPoller(): { stop: () => void } {
  let running = true;
  let lastCheck = new Date(Date.now() - OVERLAP_WINDOW_MS);

  async function pollLoop() {
    while (running) {
      const start = Date.now();
      try {
        const since = new Date(lastCheck.getTime() - OVERLAP_WINDOW_MS);
        const alerts = await fetchAlertsSince(since);

        if (alerts.length > 0) {
          const newAlerts = await pushAlerts(alerts);
          if (newAlerts.length > 0) {
            const siteIds = [...new Set(newAlerts.map(a => a.siteId))];
            logger.debug(`${newAlerts.length} new alerts pushed (${alerts.length} total from ES) for sites: ${siteIds.join(", ")}`);
          }
        }

        lastCheck = new Date();
      } catch (err) {
        logger.error("Poll error:", err);
      }

      const remaining = POLL_INTERVAL_MS - (Date.now() - start);
      if (remaining > 0) {
        await Bun.sleep(remaining);
      }
    }
  }

  pollLoop();
  logger.info("Alert poller started");

  return {
    stop() {
      running = false;
      logger.info("Alert poller stopping");
    },
  };
}
