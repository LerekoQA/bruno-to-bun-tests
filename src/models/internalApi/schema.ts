import { z } from "zod";

import { ModelIdSchema } from "../common/modelId";

export const internalApiLoginResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  capabilities: z.unknown().optional(),
});

// Body accepted by POST/PUT /hub on the internal API (which owns all camera-bridge logic).
// orgId is filled in from the site, so callers only send these.
export const hubManageRequestSchema = z.object({
  siteId: ModelIdSchema,
  hubIdStr: z.string().trim().min(1),
  location: z.string().trim().min(1),
});

// The client's afterResponse hook already camelCases the body.
export const internalApiHubSchema = z.object({
  id: ModelIdSchema,
  enabled: z.boolean(),
  orgId: ModelIdSchema,
  orgTree: z.array(ModelIdSchema),
  siteId: ModelIdSchema.nullable(),
  hubIdStr: z.string(),
  typeStr: z.string(),
  location: z.string(),
  swArch: z.string(),
  manufacturer: z.string(),
  dataOrigin: z.string(),
});

export type HubManageRequest = z.infer<typeof hubManageRequestSchema>;
export type InternalApiHub = z.infer<typeof internalApiHubSchema>;
