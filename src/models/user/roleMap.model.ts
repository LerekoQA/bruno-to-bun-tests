import { z } from "@hono/zod-openapi";

import { ModelIdSchema } from "../common/modelId";
import { UserRoleEnum } from "./userRole.enum";

export const RoleMapSchema = z.record(ModelIdSchema, z.array(UserRoleEnum));
export type RoleMap = z.infer<typeof RoleMapSchema>;
