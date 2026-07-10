import { z } from "zod";

export const monitoringTypeSchema = z.enum(["dolynk"]);
export type MonitoringType = z.infer<typeof monitoringTypeSchema>;

export const monitoringTypeParamSchema = z.object({ type: monitoringTypeSchema });

export const monitoringMessagesBodySchema = z.object({
  orgId: z.number().int().positive(),
  includeSubOrgs: z.boolean().optional().default(false),
});

export const monitoringAcceptBodySchema = z.object({
  // The org whose ARC login credentials are used; may be a parent of the site's org.
  orgId: z.number().int().positive(),
  deviceIds: z.array(z.string().min(1)).min(1),
  siteId: z.number().int().positive(),
});

export const monitoringRejectBodySchema = z.object({
  orgId: z.number().int().positive(),
  deviceIds: z.array(z.string().min(1)).min(1),
});

export type MonitoringMessagesBody = z.infer<typeof monitoringMessagesBodySchema>;
export type MonitoringAcceptBody = z.infer<typeof monitoringAcceptBodySchema>;
export type MonitoringRejectBody = z.infer<typeof monitoringRejectBodySchema>;

export type MonitoringRequestDevice = {
  deviceId: string;
  deviceName?: string;
  activationStatus: number;
};

export type MonitoringRequestGroup = {
  orgId: number;
  orgName: string;
  companyEmail?: string;
  devices: MonitoringRequestDevice[];
  errorMessage: string | null;
};
