import type { WSContext } from "hono/ws";
import type { ServerEventType, UserContextState } from "../models/realtime/event.model";
import type { ServerWebSocket } from "bun";
import type { Topic } from "../models/realtime/topic.model";
import type { DeepAlertServerWebSocket, DeepAlertWSContext } from "./types";
import type { ModelId } from "../models/common/modelId";
import { siteTopic } from "./topics";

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

export const getPresenceEventData = (siteId: ModelId, userId: ModelId, tabId: string, type: ServerEventType, alertId?: string) => ({
  type,
  topic: siteTopic(siteId),
  userId,
  tabId,
  alertId,
});
