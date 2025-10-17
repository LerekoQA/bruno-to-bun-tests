import { z } from "@hono/zod-openapi";

export const ModelIdSchema = z.number().int().positive().openapi("ModelId");

export type ModelId = z.infer<typeof ModelIdSchema>;
