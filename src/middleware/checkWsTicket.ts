import { createMiddleware } from "hono/factory";

import { WsQuerySchema } from "../models/realtime/query.model";
import { redeemTicket, type TicketPayload } from "../realtime/tickets";
import { logger as baseLogger } from "../util/logger";

const ticketLogger = baseLogger.child({ label: "WS-TICKET-GUARD" });

export type WsContextVariables = {
  ticketPayload: TicketPayload;
  tabId: string;
};

export const checkWsTicket = createMiddleware<{ Variables: WsContextVariables }>(async (c, next) => {
  const parsed = WsQuerySchema.safeParse({
    ticket: c.req.query("ticket"),
    tabId: c.req.query("tabId"),
  });

  if (!parsed.success) {
    ticketLogger.warn("ws upgrade rejected: missing or malformed ticket/tabId", parsed.error.issues);
    return c.json({ errorMessage: "Missing or malformed ticket or tabId" }, 401);
  }

  const payload = await redeemTicket(parsed.data.ticket);
  if (!payload) {
    ticketLogger.warn("ws upgrade rejected: ticket invalid or expired");
    return c.json({ errorMessage: "Invalid or expired ticket" }, 401);
  }

  c.set("ticketPayload", payload);
  c.set("tabId", parsed.data.tabId);

  await next();
});
