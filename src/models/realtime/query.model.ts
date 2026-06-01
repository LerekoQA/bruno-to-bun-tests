import { z } from "zod";

export const WsQuerySchema = z.object({
  ticket: z.uuid(),
  tabId: z.uuid(),
});
