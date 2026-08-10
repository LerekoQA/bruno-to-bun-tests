import { zHostOrIp, zPortNumber } from "util/zodHelpers";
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

// Everything the RTSP probe needs. `brand` is HTTP-digest only, so it lives on the login schema alone.
export const rtspTargetSchema = z.object({
  ip: zHostOrIp,
  username: z.string(),
  password: z.string(),
  // RTSP path to DESCRIBE; some cameras drop DESCRIBE on "/"
  path: z.string().optional(),
  // RTSP port, not the HTTP login port — WireGuard's cameraLogin has its own `port` that defaults to 80.
  rtspPort: zPortNumber.optional(),
});

export const cameraLoginRequestSchema = rtspTargetSchema.extend({ brand: z.string() });

// Shaped like internalApiLoginResponseSchema but kept separate: different service, versioned
// independently in another repo, so sharing one schema would let either silently reshape the other.
export const cameraRtspDescribeResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  capabilities: z.unknown().optional(),
});
