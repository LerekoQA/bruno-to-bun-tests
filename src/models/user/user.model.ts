import { z } from "@hono/zod-openapi";

import { zodArrayIgnoreUnknown } from "../../util/zodHelpers";
import { ModelIdSchema } from "../common/modelId";
import { UserRoleEnum } from "./userRole.enum";

export const UserSchema = z.object({
  userId: ModelIdSchema,
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  entryOrgId: ModelIdSchema,
});

export const UserClaimsSchema = z.object({
  roles: zodArrayIgnoreUnknown(UserRoleEnum, 1),
  entryOrgId: ModelIdSchema,
  entryOrgLevel: z.number().int().nonnegative(),
  entryOrgs: z.array(
    z.object({
      id: ModelIdSchema,
      name: z.string(),
    }),
  ),
});

export const JwtDataSchema = z.object({
  identity: UserSchema,
  userClaims: UserClaimsSchema,
  type: z.string(),
  fresh: z.boolean().optional(),
});

export type UserModel = z.infer<typeof UserSchema>;
export type UserClaimsModel = z.infer<typeof UserClaimsSchema>;
export type JwtDataModel = z.infer<typeof JwtDataSchema>;
