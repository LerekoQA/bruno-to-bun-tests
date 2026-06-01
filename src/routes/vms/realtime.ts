import { type Context, Hono } from "hono";
import { upgradeWebSocket } from "hono/bun";
import type { WSEvents } from "hono/ws";
import type { WsContextVariables } from "../../middleware/checkWsTicket";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { ServerEventType } from "../../models/realtime/event.model";
import { getAccessibleSiteIds } from "../../db/queries/sites";
import { handleDisconnect, handleMessage } from "../../realtime/dispatch";
import { issueTicket, type TicketPayload } from "../../realtime/tickets";
import { logger as baseLogger } from "../../util/logger";
import { getBunSocket, populateBunSocketDataWithUserContext, syncSiteSubscriptions } from "../../realtime/utils";
import type { DeepAlertServerWebSocket } from "../../realtime/types";

const logger = baseLogger.child({ label: "REALTIME-ROUTES" });

const realtimeRouter = new Hono<{ Variables: VmsValidatedVariables }>();

realtimeRouter.get("/ticket", c => {
  const user = c.get("user");
  const claims = c.get("claims");

  const ticket = issueTicket({
    userId: user.userId,
    firstName: user.firstName,
    lastName: user.lastName,
    orgIds: claims.orgIds,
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
        }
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
