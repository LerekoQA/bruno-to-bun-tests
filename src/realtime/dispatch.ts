import type { z } from "@hono/zod-openapi";
import * as Sentry from "@sentry/bun";
import { verify } from "hono/jwt";

import { getAccessibleSiteIds } from "../db/queries/sites";
import type { ModelId } from "../models/common/modelId";
import {
  ClientEventSchema,
  ClientEventType,
  type ClientPresenceLeaveEventSchema,
  type ClientPresenceUpdateEventSchema,
  ServerEventType,
  type UserContextState,
} from "../models/realtime/event.model";
import { VmsJwtDataSchema } from "../models/user/vmsUser.model";
import { convertCase } from "../util/cases";
import { logger as baseLogger } from "../util/logger";
import { FIVE_MINUTES } from "../util/time";
import { type BroadcastEvent, broadcast } from "./broadcast";
import { canAccessTopic, siteTopic } from "./topics";
import type { DeepAlertServerWebSocket, DeepAlertWSContext } from "./types";
import {
  armAuthExpiry,
  authExpiryDelayMs,
  clearAuthExpiry,
  getBunSocket,
  getPresenceEventData,
  populateBunSocketDataWithUserContext,
  syncSiteSubscriptions,
} from "./utils";

const logger = baseLogger.child({ label: "REALTIME-DISPATCH" });

// Re-auth watchdog: a socket may keep its access for at most one access-token lifetime (+grace) without
// a fresh `auth` message — bounding the access-revocation window for a client that stops refreshing.
const AUTH_EXPIRY_GRACE_MS = 30_000;
const DEFAULT_ACCESS_TOKEN_TTL_MS = +(process.env.DA_VMS_ACCESS_TOKEN_EXPIRY_SECS || FIVE_MINUTES) * 1000;
const WS_REAUTH_CLOSE_CODE = 4001;

// (Re)arm the watchdog from a token's `exp` (or the default TTL at connect time, before any auth). On
// expiry the socket is closed so the client must reconnect through the ticket flow, re-validating access.
export function scheduleReauth(bunSocket: DeepAlertServerWebSocket, tokenExpSeconds: number | undefined): void {
  const delayMs = authExpiryDelayMs(tokenExpSeconds, Date.now(), DEFAULT_ACCESS_TOKEN_TTL_MS, AUTH_EXPIRY_GRACE_MS);
  armAuthExpiry(bunSocket, delayMs, () => {
    logger.info(`[user=${bunSocket.data.userId} tab=${bunSocket.data.tabId}] access token expired without refresh — closing for re-auth`);
    bunSocket.close(WS_REAUTH_CLOSE_CODE, "reauth_required");
  });
}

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

  // Handlers run outside the HTTP request lifecycle, so an unexpected throw here would be an unhandled
  // rejection the Hono error handler never sees — capture it explicitly.
  try {
    switch (event.type) {
      case ClientEventType.PresenceLeave:
        await handlePresenceLeave(state, event);
        return;
      case ClientEventType.PresenceUpdate:
        await handlePresenceUpdate(ws, state, event);
        return;
      case ClientEventType.Auth:
        await handleAuth(ws, state, event.token);
        return;
    }
  } catch (err) {
    logger.error(`[user=${state.userId} tab=${state.tabId}] error handling event=${event.type}`, err);
    Sentry.captureException(err);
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

  const joinEvent: BroadcastEvent = {
    type: ServerEventType.PresenceUpdate,
    topic,
    userId: state.userId,
    tabId: state.tabId,
    alertId,
  };

  const latestSiteId = ws.raw?.data.latestSiteId;
  if (latestSiteId && latestSiteId !== siteId) {
    logger.info(`[user=${state.userId}] presence leave for site=${latestSiteId}`);
    broadcast(getPresenceEventData(latestSiteId, state.userId, state.tabId, ServerEventType.PresenceLeave));
  }

  populateBunSocketDataWithUserContext(ws, { latestSiteId: siteId });
  broadcast(joinEvent);
}

async function handlePresenceLeave(state: UserContextState, event: z.infer<typeof ClientPresenceLeaveEventSchema>): Promise<void> {
  const { siteId, alertId } = event;
  const topic = siteTopic(siteId);
  const allowed = await canAccessTopic(topic, state.userId, state.orgIds);

  if (!allowed) {
    logger.warn(`[user=${state.userId}] denied setState for site=${siteId}`);
    return;
  }

  // track latestSiteId to be able to handle socket disconnect leave event
  broadcast(getPresenceEventData(siteId, state.userId, state.tabId, ServerEventType.PresenceLeave, alertId));
}

async function handleAuth(ws: DeepAlertWSContext, state: UserContextState, token: string): Promise<void> {
  const orgIds: ModelId[] = [];
  let tokenExpSeconds: number | undefined;

  try {
    const secret = process.env.DA_JWT_SECRET_KEY;
    const decoded = await verify(token, secret, "HS256");
    tokenExpSeconds = typeof decoded.exp === "number" ? decoded.exp : undefined;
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
  // Re-arm the watchdog off this token's exp so the socket lives only as long as the token is valid.
  scheduleReauth(bunSocket, tokenExpSeconds);
  logger.info(`[user=${state.userId} tab=${state.tabId}] re-synced to ${siteIds.length} site(s) after auth refresh`);
}

export async function handleDisconnect(ws: DeepAlertWSContext) {
  const bunSocket = getBunSocket(ws);

  if (!bunSocket) {
    return;
  }

  clearAuthExpiry(bunSocket);

  const { latestSiteId: siteId, userId, tabId } = bunSocket.data;

  if (siteId) {
    broadcast(getPresenceEventData(siteId, userId, tabId, ServerEventType.PresenceLeave));
    logger.info(`[user=${userId} tab=${tabId}] presence leave on disconnect for site=${siteId}`);
  }
}
