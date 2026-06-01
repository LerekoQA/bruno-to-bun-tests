import { z } from "@hono/zod-openapi";

import { ModelIdSchema } from "../common/modelId";

export const VmsUserSchema = z.object({
  userId: ModelIdSchema,
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
});

export const VmsUserClaimsSchema = z.object({
  roles: z.array(z.string()),
  orgIds: z.array(z.number().int()),
});

export const VmsJwtDataSchema = z.object({
  identity: VmsUserSchema,
  userClaims: VmsUserClaimsSchema,
  type: z.string(),
});

// Minimal user profile returned to VMS clients — intentionally excludes contact details and metadata
export const VmsUserProfileSchema = z.object({
  id: z.string(),
  username: z.string().nullish(),
  firstName: z.string().nullish(),
  lastName: z.string().nullish(),
});

export type VmsUserModel = z.infer<typeof VmsUserSchema>;
export type VmsUserClaimsModel = z.infer<typeof VmsUserClaimsSchema>;
export type VmsJwtDataModel = z.infer<typeof VmsJwtDataSchema>;
export type VmsUserProfileModel = z.infer<typeof VmsUserProfileSchema>;
