import type { ModelId } from "../models/common/modelId";
import { TTLMap } from "../util/ttlMap";

const TICKET_TTL_MS = 30_000;

export interface TicketPayload {
  userId: ModelId;
  orgIds: ModelId[];
  firstName: string;
  lastName: string;
  // Access token's exp (unix seconds) at /ticket time — seeds the WS re-auth watchdog at connect.
  tokenExp?: number;
}

const tickets = new TTLMap<string, TicketPayload>(TICKET_TTL_MS);

export function issueTicket(payload: TicketPayload): string {
  const ticket = crypto.randomUUID();
  tickets.set(ticket, payload);
  return ticket;
}

export function redeemTicket(ticket: string): TicketPayload | null {
  const payload = tickets.get(ticket);
  if (!payload) {
    return null;
  }

  tickets.delete(ticket);
  return payload;
}
