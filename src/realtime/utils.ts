import type { ServerWebSocket } from "bun";

import type { WSContext } from "hono/ws";

import type { ModelId } from "../models/common/modelId";
import type { ServerEventType, UserContextState } from "../models/realtime/event.model";
import type { Topic } from "../models/realtime/topic.model";
import type { BroadcastEvent } from "./broadcast";
import { siteTopic } from "./topics";
import type { DeepAlertServerWebSocket, DeepAlertWSContext } from "./types";

export const getBunSocket = (ws: DeepAlertWSContext): DeepAlertServerWebSocket | undefined => ws.raw;

export const syncSiteSubscriptions = (bunSocket: DeepAlertServerWebSocket, siteIds: ModelId[]): void => {
  const allowedSubscriptions = new Set<Topic>(siteIds.map(siteTopic));

  // Remove subscriptions to sites the user no longer has access to
  for (const topic of [...bunSocket.subscriptions] as Topic[]) {
    if (!allowedSubscriptions.has(topic)) {
      bunSocket.unsubscribe(topic);
    }
  }

  // Add subscriptions to new sites the user has access to
  for (const topic of allowedSubscriptions) {
    if (!bunSocket.isSubscribed(topic)) {
      bunSocket.subscribe(topic);
    }
  }
};

export const populateBunSocketDataWithUserContext = (
  ws: WSContext<ServerWebSocket<UserContextState>>,
  data: Partial<UserContextState>,
): void => {
  if (!ws.raw) {
    return;
  }

  ws.raw.data = { ...ws.raw.data, ...data };
};

export const getPresenceEventData = (
  siteId: ModelId,
  userId: ModelId,
  tabId: string,
  type: ServerEventType.PresenceUpdate | ServerEventType.PresenceLeave,
  alertId?: string,
): BroadcastEvent => ({ type, topic: siteTopic(siteId), userId, tabId, alertId }) as BroadcastEvent;

// Access-token-expiry watchdog. The WS only re-checks access when the client sends an `auth` message,
// so without this a socket keeps its last-synced subscriptions forever if the client stops refreshing.

// ms until a socket armed with this token should be force-closed: the token `exp` (unix seconds) plus a
// grace margin, or a default TTL when no exp is known (connect time, before the first auth). Never negative.
export function authExpiryDelayMs(expSeconds: number | undefined, now: number, defaultTtlMs: number, graceMs: number): number {
  const deadlineMs = (typeof expSeconds === "number" ? expSeconds * 1000 : now + defaultTtlMs) + graceMs;
  return Math.max(0, deadlineMs - now);
}

export function clearAuthExpiry(bunSocket: DeepAlertServerWebSocket): void {
  if (bunSocket.data.authExpiryTimer) {
    clearTimeout(bunSocket.data.authExpiryTimer);
  }
}

export function armAuthExpiry(bunSocket: DeepAlertServerWebSocket, delayMs: number, onExpire: () => void): void {
  clearAuthExpiry(bunSocket);
  bunSocket.data = { ...bunSocket.data, authExpiryTimer: setTimeout(onExpire, delayMs) };
}
