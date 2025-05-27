import { z } from "zod/v4";

export const ModelIdSchema = z.number().int().positive();

export type ModelId = z.infer<typeof ModelIdSchema>;
