import * as Sentry from "@sentry/bun";
import { createMiddleware } from "hono/factory";
import type { JwtVariables } from "hono/jwt";

import type { VmsUserClaimsModel, VmsUserModel } from "../models/user/vmsUser.model";
import { VmsJwtDataSchema } from "../models/user/vmsUser.model";
import { logger as baseLogger } from "../util/logger";
import { verifyAndDecodeJwt } from "./decodeUser";

const logger = baseLogger.child({ label: "VMS-JWT-DECODE" });

export type VmsValidatedVariables = JwtVariables & {
  user: VmsUserModel;
  claims: VmsUserClaimsModel;
  tokenType: string;
};

export const decodeVmsUser = createMiddleware<{ Variables: VmsValidatedVariables }>(async (c, next) => {
  try {
    const validatedPayload = await verifyAndDecodeJwt(c, VmsJwtDataSchema);
    c.set("user", validatedPayload.identity);
    c.set("claims", validatedPayload.userClaims);
    c.set("tokenType", validatedPayload.type);
    Sentry.setUser({
      id: validatedPayload.identity.userId,
      username: validatedPayload.identity.username,
      orgIds: validatedPayload.userClaims.orgIds,
      roles: validatedPayload.userClaims.roles,
    });
  } catch (error) {
    logger.error("JWT verification failed:", error);
    return c.json({ errorMessage: "invalid or expired token" }, 401);
  }
  await next();
});
