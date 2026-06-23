import { startAlertPoller } from "./poller";
import { type AlertServer, startAlertReader } from "./reader";

// Start the live-alert pipeline: poller (Timescale → Redis stream) + reader (stream → WS topics).
// Every instance runs both; the poller's SET NX dedup keeps each change to a single stream write.
export function startAlertStream(server: AlertServer): { stop: () => void } {
  const poller = startAlertPoller();
  const reader = startAlertReader(server);
  return {
    stop() {
      poller.stop();
      reader.stop();
    },
  };
}
