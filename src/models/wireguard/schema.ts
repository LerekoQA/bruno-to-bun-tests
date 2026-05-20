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
