import type { z } from "@hono/zod-openapi";
import { verify } from "hono/jwt";
import {
  ClientEventSchema,
  ClientEventType,
  type ServerEventModel,
  ServerEventType,
  type UserContextState,
  type ClientPresenceUpdateEventSchema,
  type ClientPresenceLeaveEventSchema,
} from "../models/realtime/event.model";
import { VmsJwtDataSchema } from "../models/user/vmsUser.model";
import { getAccessibleSiteIds } from "../db/queries/sites";
import { convertCase } from "../util/cases";
import { logger as baseLogger } from "../util/logger";
import { canAccessTopic, siteTopic } from "./topics";
import type { DeepAlertWSContext } from "./types";
import { getBunSocket, getPresenceEventData, populateBunSocketDataWithUserContext, syncSiteSubscriptions } from "./utils";
import type { ModelId } from "../models/common/modelId";

const logger = baseLogger.child({ label: "REALTIME-DISPATCH" });

export async function handleMessage(ws: DeepAlertWSContext, message: string): Promise<void> {
  let parsedJson: unknown;
  const state = ws.raw?.data;

  if (!state) {
    logger.warn("failed to get user state");
    return;
  }

  try {
    parsedJson = JSON.parse(message);
  } catch {
    logger.warn(`[user=${state.userId} tab=${state.tabId}] failed to parse incoming message:`, message);
    return;
  }

  const result = ClientEventSchema.safeParse(parsedJson);
  if (!result.success) {
    logger.warn(`[user=${state.userId} tab=${state.tabId}] invalid client event`, result.error.issues);
    return;
  }

  const event = result.data;
  logger.debug(`[user=${state.userId} tab=${state.tabId}] event=${event.type}`);

  switch (event.type) {
    case ClientEventType.PresenceLeave:
      return handlePresenceLeave(ws, state, event);
    case ClientEventType.PresenceUpdate:
      return handlePresenceUpdate(ws, state, event);
    case ClientEventType.Auth:
      return handleAuth(ws, state, event.token);
  }
}

async function handlePresenceUpdate(
  ws: DeepAlertWSContext,
  state: UserContextState,
  event: z.infer<typeof ClientPresenceUpdateEventSchema>,
): Promise<void> {
  const { siteId, alertId } = event;
  const topic = siteTopic(siteId);
  const allowed = await canAccessTopic(topic, state.userId, state.orgIds);

  if (!allowed) {
    logger.warn(`[user=${state.userId}] denied presence update for site=${siteId}`);
    return;
  }

  const joinEvent: ServerEventModel = {
    type: ServerEventType.PresenceUpdate,
    topic,
    userId: state.userId,
    tabId: state.tabId,
    alertId,
  };

  const latestSiteId = ws.raw?.data.latestSiteId;
  if (latestSiteId && latestSiteId !== siteId) {
    logger.info(`[user=${state.userId}] presence leave for site=${latestSiteId}`);
    const leaveEvent = getPresenceEventData(latestSiteId, state.userId, state.tabId, ServerEventType.PresenceLeave);
    getBunSocket(ws)?.publish(siteTopic(latestSiteId), JSON.stringify(leaveEvent));
  }

  populateBunSocketDataWithUserContext(ws, { latestSiteId: siteId });
  getBunSocket(ws)?.publish(topic, JSON.stringify(joinEvent));
}

async function handlePresenceLeave(
  ws: DeepAlertWSContext,
  state: UserContextState,
  event: z.infer<typeof ClientPresenceLeaveEventSchema>,
): Promise<void> {
  const { siteId, alertId } = event;
  const topic = siteTopic(siteId);
  const allowed = await canAccessTopic(topic, state.userId, state.orgIds);

  if (!allowed) {
    logger.warn(`[user=${state.userId}] denied setState for site=${siteId}`);
    return;
  }

  // track latestSiteId to be able to handle socket disconnect leave event
  const leaveEvent = getPresenceEventData(siteId, state.userId, state.tabId, ServerEventType.PresenceLeave, alertId);
  getBunSocket(ws)?.publish(topic, JSON.stringify(leaveEvent));
}

async function handleAuth(ws: DeepAlertWSContext, state: UserContextState, token: string): Promise<void> {
  const orgIds: ModelId[] = [];

  try {
    const secret = process.env.DA_JWT_SECRET_KEY;
    const decoded = await verify(token, secret, "HS256");
    const parsed = VmsJwtDataSchema.parse(convertCase(decoded));

    // The refresh token must belong to the connected user — never let one socket adopt another user's claims.
    if (parsed.identity.userId !== state.userId) {
      logger.warn(`[user=${state.userId} tab=${state.tabId}] auth event with token for user=${parsed.identity.userId}`);
      return;
    }

    orgIds.push(...parsed.userClaims.orgIds);
  } catch (err) {
    logger.warn(`[user=${state.userId} tab=${state.tabId}] auth event with invalid token`, err);
    return;
  }

  const bunSocket = getBunSocket(ws);
  if (!bunSocket) {
    return;
  }

  populateBunSocketDataWithUserContext(ws, { orgIds });

  // Revisit subscriptions according to the new access token: add newly granted sites, drop revoked ones.
  const siteIds = await getAccessibleSiteIds(state.userId, orgIds);
  syncSiteSubscriptions(bunSocket, siteIds);
  logger.info(`[user=${state.userId} tab=${state.tabId}] re-synced to ${siteIds.length} site(s) after auth refresh`);
}

export async function handleDisconnect(ws: DeepAlertWSContext) {
  const bunSocket = getBunSocket(ws);

  if (!bunSocket) {
    return;
  }

  const { latestSiteId: siteId, userId, tabId } = bunSocket.data;

  if (siteId) {
    const leaveEvent = getPresenceEventData(siteId, userId, tabId, ServerEventType.PresenceLeave);
    getBunSocket(ws)?.publish(siteTopic(siteId), JSON.stringify(leaveEvent));
    logger.info(`[user=${userId} tab=${tabId}] presence leave on disconnect for site=${siteId}`);
  }
}
