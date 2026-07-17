import type { z } from "@hono/zod-openapi";
import * as Sentry from "@sentry/bun";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { JwtVariables } from "hono/jwt";
import { jwt } from "hono/jwt";

import { JwtDataSchema, type UserClaimsModel, type UserModel } from "../models/user/user.model";
import { convertCase } from "../util/cases";
import { addLogContext, logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "JWT-DECODE" });

/** Verify the JWT, convert keys to camelCase, and parse against the given Zod schema. */
export async function verifyAndDecodeJwt<T extends z.ZodTypeAny>(c: Context, schema: T): Promise<z.infer<T>> {
  let result: z.infer<T> | undefined;
  const jwtMiddleware = jwt({ secret: process.env.DA_JWT_SECRET_KEY, alg: "HS256" });
  await jwtMiddleware(c, async () => {
    const payload = c.get("jwtPayload");
    const modifiedPayload = convertCase(payload);
    result = schema.parse(modifiedPayload);
  });
  if (result === undefined) {
    throw new Error("JWT middleware did not produce a payload");
  }
  return result;
}

export type ValidatedVariables = JwtVariables & {
  user: UserModel;
  claims: UserClaimsModel;
  tokenType: string;
  passedResourceCheck?: boolean;
};
export type ValidatedContext = Context<{ Variables: ValidatedVariables }>;

export const decodeUser = createMiddleware<{ Variables: ValidatedVariables }>(async (c, next) => {
  try {
    const validatedPayload = await verifyAndDecodeJwt(c, JwtDataSchema);
    c.set("user", validatedPayload.identity);
    c.set("claims", validatedPayload.userClaims);
    c.set("tokenType", validatedPayload.type);
    addLogContext(c, { authUserId: validatedPayload.identity.userId });
    Sentry.setUser({
      id: validatedPayload.identity.userId,
      username: validatedPayload.identity.username,
      orgId: validatedPayload.userClaims.entryOrgId,
      roles: validatedPayload.userClaims.roles,
    });
    Sentry.setTag("org_id", validatedPayload.userClaims.entryOrgId);
  } catch (error) {
    logger.error("JWT verification failed:", error);
    return c.json({ error: "Invalid or expired token" }, 401);
  }
  await next();
});
