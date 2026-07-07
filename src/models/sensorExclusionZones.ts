import { z } from "zod";

export const ExclusionZoneSchema = z.object({
  points: z.array(z.object({ x: z.number(), y: z.number() })).min(3),
});

export type ExclusionZone = z.infer<typeof ExclusionZoneSchema>;

export const UpdateExclusionZonesBodySchema = z.object({
  zones: z.array(ExclusionZoneSchema),
});

export type UpdateExclusionZonesBody = z.infer<typeof UpdateExclusionZonesBodySchema>;
