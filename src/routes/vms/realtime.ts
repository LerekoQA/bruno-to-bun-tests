import * as Sentry from "@sentry/bun";
import { type Context, Hono } from "hono";
import { upgradeWebSocket } from "hono/bun";
import type { WSEvents } from "hono/ws";
import { getAccessibleSiteIds } from "../../db/queries/sites";
import type { WsContextVariables } from "../../middleware/checkWsTicket";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { ServerEventType } from "../../models/realtime/event.model";
import { handleDisconnect, handleMessage, scheduleReauth } from "../../realtime/dispatch";
import { issueTicket, type TicketPayload } from "../../realtime/tickets";
import type { DeepAlertServerWebSocket } from "../../realtime/types";
import { getBunSocket, populateBunSocketDataWithUserContext, syncSiteSubscriptions } from "../../realtime/utils";
import { logger as baseLogger } from "../../util/logger";

const logger = baseLogger.child({ label: "REALTIME-ROUTES" });

const realtimeRouter = new Hono<{ Variables: VmsValidatedVariables }>();

realtimeRouter.get("/ticket", c => {
  const user = c.get("user");
  const claims = c.get("claims");
  // Carry the access token's exp so the WS seeds its re-auth watchdog with the real deadline at connect.
  const jwtPayload = c.get("jwtPayload");
  const tokenExp = typeof jwtPayload?.exp === "number" ? jwtPayload.exp : undefined;

  const ticket = issueTicket({
    userId: user.userId,
    firstName: user.firstName,
    lastName: user.lastName,
    orgIds: claims.orgIds,
    tokenExp,
  });

  return c.json({ ticket });
});

const createWsEvents = (c: Context<{ Variables: WsContextVariables }>): WSEvents<DeepAlertServerWebSocket> => {
  const payload = c.get("ticketPayload") as TicketPayload;
  const tabId = c.get("tabId");

  return {
    onOpen: async (_event, ws) => {
      populateBunSocketDataWithUserContext(ws, { userId: payload.userId, tabId, orgIds: payload.orgIds });

      // Subscribe to every site the user can access
      let siteCount = 0;
      const bunSocket = getBunSocket(ws);
      if (bunSocket) {
        try {
          const siteIds = await getAccessibleSiteIds(payload.userId, payload.orgIds);
          syncSiteSubscriptions(bunSocket, siteIds);
          siteCount = siteIds.length;
        } catch (err) {
          logger.error(`[user=${payload.userId} tab=${tabId}] failed to subscribe to sites`, err);
          Sentry.captureException(err);
        }
        // Seed the re-auth watchdog with the access token's exp captured at /ticket (falls back to the
        // default TTL if absent); the first `auth` message re-arms it off the next token's exp.
        scheduleReauth(bunSocket, payload.tokenExp);
      }

      ws.send(JSON.stringify({ type: ServerEventType.Connected, userId: payload.userId, serverTime: Date.now(), siteCount }));
      logger.info(`[user=${payload.userId} tab=${tabId}] connected, subscribed to ${siteCount} site(s)`);
    },
    onMessage: async (event, ws) => {
      if (typeof event.data === "string") {
        await handleMessage(ws, event.data);
      } else {
        logger.warn(`[user=${payload.userId} tab=${tabId}] ignored non-string message of type ${typeof event.data}`);
      }
    },
    onClose: (_event, ws) => {
      handleDisconnect(ws);
      logger.info(`[user=${payload.userId} tab=${tabId}] disconnected`);
    },
    onError: event => {
      logger.error(`[user=${payload.userId} tab=${tabId}] ws error`, event);
    },
  };
};

export const wsUpgradeHandler = upgradeWebSocket(createWsEvents);

export default realtimeRouter;
