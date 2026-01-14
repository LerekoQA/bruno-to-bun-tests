import { createMiddleware } from "hono/factory";
import type { JwtVariables } from "hono/jwt";
import { jwt } from "hono/jwt";

import type { Context } from "hono";
import { JwtDataSchema, type UserClaimsModel, type UserModel } from "../models/user/user.model";
import { convertCase } from "../util/cases";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "JWT-DECODE" });

export type ValidatedVariables = JwtVariables & {
  user: UserModel;
  claims: UserClaimsModel;
  tokenType: string;
  passedResourceCheck?: boolean;
};
export type ValidatedContext = Context<{ Variables: ValidatedVariables }>;

export const decodeUser = createMiddleware<{ Variables: ValidatedVariables }>(async (c, next) => {
  try {
    // Use the JWT middleware to verify the token
    const jwtMiddleware = jwt({ secret: process.env.DA_JWT_SECRET_KEY, alg: "HS256" });
    await jwtMiddleware(c, async () => {
      // JWT middleware will set the "jwtPayload" variable
      const payload = c.get("jwtPayload");
      const modifiedPayload = convertCase(payload);
      const validatedPayload = JwtDataSchema.parse(modifiedPayload);
      c.set("user", validatedPayload.identity);
      c.set("claims", validatedPayload.userClaims);
      c.set("tokenType", validatedPayload.type);
    });
  } catch (error) {
    logger.error("JWT verification failed:", error);
    return c.json({ error: "Invalid or expired token" }, 401);
  }
  await next();
});
