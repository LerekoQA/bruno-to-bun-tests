import type { RedisClient } from "bun";

import * as Sentry from "@sentry/bun";

import { type ServerEventModel, ServerEventSchema } from "../models/realtime/event.model";
import type { Topic } from "../models/realtime/topic.model";
import { redis } from "../util/cache";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "REALTIME-BROADCAST" });

// Single fan-out channel: every container subscribes and republishes to its own local WS topics, so a
// REST/WS handler on any one container reaches subscribers on all of them (Bun topics are per-process).
const BROADCAST_CHANNEL = "realtime:broadcast";

// Server events that can be broadcast: routed on their own `topic` field.
export type BroadcastEvent = Extract<ServerEventModel, { topic: Topic }>;

// The slice of Bun's Server the subscriber needs — narrowed so it can be stubbed in tests.
export interface BroadcastPublisher {
  publish(topic: string, data: string): unknown;
}

// Fire-and-forget publish: never awaited, so a Redis outage can't stall the calling REST/WS action
// (Bun's client queues commands through reconnect backoff rather than rejecting promptly). Errors are
// logged; clients re-sync on (re)connect. Consecutive broadcasts stay ordered (shared client queue).
export function broadcast(event: BroadcastEvent): void {
  redis
    .publish(BROADCAST_CHANNEL, JSON.stringify(event))
    .catch(err => logger.error(`broadcast publish failed (topic=${event.topic} type=${event.type})`, err));
}

// Validate one channel message and republish it verbatim to its event's topic. Malformed messages are
// dropped + logged, never thrown (the subscriber callback must stay alive).
export function handleBroadcastMessage(message: string, server: BroadcastPublisher): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch {
    logger.warn("dropping unparseable broadcast message");
    return;
  }
  const result = ServerEventSchema.safeParse(parsed);
  if (!result.success) {
    logger.warn("dropping invalid broadcast event", result.error.issues);
    return;
  }
  const event = result.data;
  if (!("topic" in event)) {
    logger.warn(`dropping broadcast event without a topic (type=${event.type})`);
    return;
  }
  server.publish(event.topic, message);
}

const RESUBSCRIBE_DELAY_MS = 5000;

// Per-container subscriber on a dedicated connection (subscribing locks it for most commands);
// republishes every event to local WS subscribers. Supervised: the client doesn't resubscribe after a
// drop, so on close/failure the loop opens a fresh connection — else the container silently goes deaf.
export function startBroadcastSubscriber(server: BroadcastPublisher): { stop: () => void } {
  let client: RedisClient | undefined;
  let stopped = false;

  (async () => {
    while (!stopped) {
      try {
        const sub = await redis.duplicate();
        if (stopped) {
          sub.close();
          return;
        }
        client = sub;
        const closed = new Promise<void>(resolve => {
          sub.onclose = err => {
            if (!stopped) {
              logger.warn("Broadcast subscriber connection closed; resubscribing", err);
            }
            resolve();
          };
        });
        await sub.subscribe(BROADCAST_CHANNEL, message => handleBroadcastMessage(message, server));
        logger.info("Broadcast subscriber started");
        await closed;
      } catch (err) {
        logger.error("Broadcast subscriber error; retrying", err);
        Sentry.captureException(err);
      }
      if (!stopped) {
        await Bun.sleep(RESUBSCRIBE_DELAY_MS);
      }
    }
  })().catch(err => {
    logger.error("Broadcast subscriber loop exited unexpectedly", err);
    Sentry.captureException(err);
  });

  return {
    stop() {
      stopped = true;
      client?.close();
      logger.info("Broadcast subscriber stopping");
    },
  };
}
