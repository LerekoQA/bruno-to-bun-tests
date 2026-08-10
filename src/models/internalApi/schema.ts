import { z } from "zod";

export const internalApiLoginResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  capabilities: z.unknown().optional(),
});
