import { z } from "zod";

// Cheap pre-flight so obviously malformed tokens never hit the network.
export const telegramTokenSchema = z
  .string()
  .regex(/^\d+:[A-Za-z0-9_-]{30,}$/, "That doesn't look like a bot token — open @BotFather, send /token, and copy it exactly");

export const createBotSchema = z.object({
  orgId: z.number().int().positive(),
  name: z.string().min(1).max(128),
  token: telegramTokenSchema,
});

export const updateBotSchema = z
  .object({
    name: z.string().min(1).max(128),
    enabled: z.boolean(),
    token: telegramTokenSchema,
  })
  .partial()
  .refine(v => Object.keys(v).length > 0, "Nothing to update");

export const listBotsQuerySchema = z
  .object({
    orgId: z.coerce.number().int().positive().optional(),
    siteId: z.coerce.number().int().positive().optional(),
  })
  .refine(v => (v.orgId !== undefined) !== (v.siteId !== undefined), "Provide exactly one of orgId or siteId");

export const botIdParamSchema = z.object({ botId: z.coerce.number().int().positive() });

export const testBotSchema = z.object({
  chatId: z.union([z.number().int(), z.string().min(1)]).optional(),
  sendMessage: z.boolean().default(false),
});
