import { z } from "zod";

export const ModelIdSchema = z.number().int().positive();

export type ModelId = z.infer<typeof ModelIdSchema>;
