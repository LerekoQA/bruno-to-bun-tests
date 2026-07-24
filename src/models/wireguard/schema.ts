import { z } from "zod";

import { CameraBrandSchema } from "../camera/brand";

export const cameraScanSchema = z.object({
  ipStart: z.ipv4(),
  ipEnd: z.ipv4(),
  brands: z.array(CameraBrandSchema).optional(),
  timeoutSecs: z.number().int().positive().optional(),
  maxThreads: z.number().int().positive().optional(),
});

export type CameraScanParams = z.infer<typeof cameraScanSchema>;

export enum TunnelRole {
  Primary = "primary",
  Secondary = "secondary",
  Emergency = "emergency",
}

export const TunnelRoleSchema = z.enum(TunnelRole);

export const cameraLoginResponseSchema = z.object({ success: z.boolean(), reason: z.string().optional() });
