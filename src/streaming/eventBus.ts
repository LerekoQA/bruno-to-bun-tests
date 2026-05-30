import type { ModelId } from "../models/common/modelId";
import type { VmsStreamAlert } from "../models/elastic/alert";
import { logger as baseLogger } from "../util/logger";
import { HEARTBEAT_INTERVAL_MS } from "./config";

const logger = baseLogger.child({ label: "EVENT-BUS" });

export class EventBus<T> {
  private subscribers = new Map<ModelId, Set<(event: T) => void>>();
  private heartbeatTimers = new Map<() => void, Timer>();

  constructor(private getKey: (event: T) => ModelId) {}

  subscribe(keys: ModelId[], onEvent: (event: T) => void, onHeartbeat: () => void): () => void {
    logger.debug(`New subscription for keys: ${JSON.stringify(keys)}`);
    for (const key of keys) {
      let set = this.subscribers.get(key);
      if (!set) {
        set = new Set();
        this.subscribers.set(key, set);
      }
      set.add(onEvent);
    }
    const timer = setInterval(onHeartbeat, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimers.set(onHeartbeat, timer);
    logger.debug(`Subscriber map keys: ${JSON.stringify([...this.subscribers.keys()])}`);

    return () => {
      logger.debug(`Unsubscribing from keys: ${JSON.stringify(keys)}`);
      for (const key of keys) {
        const set = this.subscribers.get(key);
        if (set) {
          set.delete(onEvent);
          if (set.size === 0) {
            this.subscribers.delete(key);
          }
        }
      }
      clearInterval(this.heartbeatTimers.get(onHeartbeat));
      this.heartbeatTimers.delete(onHeartbeat);
    };
  }

  hasSubscribers(key: ModelId): boolean {
    const set = this.subscribers.get(key);
    return set !== undefined && set.size > 0;
  }

  publish(event: T): void {
    const key = this.getKey(event);
    logger.debug("Publishing event", { key });
    const set = this.subscribers.get(key);
    if (set) {
      logger.debug(`Delivering to ${set.size} subscriber(s)`);
      for (const cb of set) {
        cb(event);
      }
    }
  }
}

export const alertEventBus = new EventBus<VmsStreamAlert>(alert => alert.siteId);
