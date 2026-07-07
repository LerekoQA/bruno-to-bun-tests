import { z } from "zod";

export const createSensorSchema = z.object({
  siteId: z.number().int().positive(),
  tag: z.string().optional(),
  humanName: z.string().optional(),
  hubId: z.number().int().positive().optional(),
  enabled: z.boolean().optional(),
  sensorType: z.string().optional(),
});

export type CreateSensorParams = z.infer<typeof createSensorSchema>;
