import { z } from "zod";

export const UpdateTalkbackBodySchema = z.object({
  enabled: z.boolean(),
});

export type UpdateTalkbackBody = z.infer<typeof UpdateTalkbackBodySchema>;
