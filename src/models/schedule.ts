import { z } from "@hono/zod-openapi";

import { timeSchema } from "./time";

export const scheduleSchema = z
  .object({
    days: z
      .array(z.number().int().min(1).max(7)) // ISO weekday: 1 = Mon ... 7 = Sun
      .nonempty()
      .refine(days => new Set(days).size === days.length, "Duplicate days in schedule window"),
    start: timeSchema,
    end: timeSchema,
  })
  .refine(window => window.end > window.start, {
    message: "Schedule window `end` must be after `start`",
    path: ["end"],
  });

export type Schedule = z.infer<typeof scheduleSchema>;
