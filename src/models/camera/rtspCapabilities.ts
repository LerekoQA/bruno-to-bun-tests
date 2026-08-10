import { z } from "zod";

export const RtspMediaSchema = z.object({
  type: z.string(),
  codec: z.string(),
  payloadType: z.number(),
  clockRate: z.number().optional(),
  channels: z.number().optional(),
  isBackChannel: z.boolean(),
  // Video only, and only when the SDP advertises them.
  width: z.number().optional(),
  height: z.number().optional(),
  frameRate: z.number().optional(),
});

export enum AudioCodec {
  PCMU = "PCMU",
  PCMA = "PCMA",
}

// Only ever G711: the browser encodes the mic itself, so a backchannel in any
// other codec is reported as unsupported rather than half-supported.
export const RtspBackChannelSchema = z.object({
  codec: z.enum(AudioCodec),
  payloadType: z.number(),
  sampleRate: z.number(),
  channels: z.number(),
});

export const RtspCapabilitiesSchema = z.object({
  medias: z.array(RtspMediaSchema),
  backchannel: RtspBackChannelSchema.nullable(),
  sdp: z.string().optional(),
});

export type RtspMedia = z.infer<typeof RtspMediaSchema>;
export type RtspBackChannel = z.infer<typeof RtspBackChannelSchema>;
export type RtspCapabilities = z.infer<typeof RtspCapabilitiesSchema>;
