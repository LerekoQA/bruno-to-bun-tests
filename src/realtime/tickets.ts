import { z } from "zod";

import { ModelIdSchema } from "../models/common/modelId";
import { redis } from "../util/cache";

export const WS_TICKET_PREFIX = "vms_ws_tickets";
export const TICKET_TTL_SECONDS = 30;

export const TicketPayloadSchema = z.object({
  userId: ModelIdSchema,
  orgIds: z.array(ModelIdSchema),
  firstName: z.string(),
  lastName: z.string(),
  // Access token's exp (unix seconds) at /ticket time — seeds the WS re-auth watchdog at connect.
  tokenExp: z.number().optional(),
});

export type TicketPayload = z.infer<typeof TicketPayloadSchema>;

// Issue a temporary ticket, stored in Redis for cross-replica redemption
export async function issueTicket(payload: TicketPayload): Promise<string> {
  const ticket = crypto.randomUUID();
  await redis.set(`${WS_TICKET_PREFIX}:${ticket}`, JSON.stringify(payload), "EX", TICKET_TTL_SECONDS);
  return ticket;
}

// Redeem and parse ticket from Redis
export async function redeemTicket(ticket: string): Promise<TicketPayload | null> {
  const data = await redis.getdel(`${WS_TICKET_PREFIX}:${ticket}`);
  if (!data) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }

  const result = TicketPayloadSchema.safeParse(parsed);
  return result.success ? result.data : null;
}
