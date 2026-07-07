import { z } from "zod";

export const monitoringTypeSchema = z.enum(["dolynk"]);
export type MonitoringType = z.infer<typeof monitoringTypeSchema>;

export const monitoringTypeParamSchema = z.object({ type: monitoringTypeSchema });

export const monitoringMessagesBodySchema = z.object({
  orgId: z.number().int().positive(),
});

export const monitoringAcceptBodySchema = z.object({
  orgId: z.number().int().positive(),
  deviceIds: z.array(z.string().min(1)).min(1),
  siteId: z.number().int().positive(),
});

export type MonitoringMessagesBody = z.infer<typeof monitoringMessagesBodySchema>;
export type MonitoringAcceptBody = z.infer<typeof monitoringAcceptBodySchema>;
