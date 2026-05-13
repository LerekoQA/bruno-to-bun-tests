import { createHash, randomBytes } from "node:crypto";
import { z } from "@hono/zod-openapi";
import { zValidator } from "@hono/zod-validator";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { sign } from "hono/jwt";

import { db } from "../../db";
import { userHasAnyVmsSite } from "../../db/queries/sites";
import { alertWebUserOrg } from "../../db/schemas/alertWebUserOrg";
import { alertWebUserRole } from "../../db/schemas/alertWebUserRole";
import { orgs } from "../../db/schemas/orgs";
import { roles } from "../../db/schemas/roles";
import { users } from "../../db/schemas/users";
import { redis } from "../../util/cache";
import { apiPrefix } from "../../util/config";
import { logger as baseLogger } from "../../util/logger";
import { FIVE_MINUTES, ONE_DAY } from "../../util/time";
import { verifyPassword } from "../../util/verifyPassword";

const logger = baseLogger.child({ label: "VMS-AUTH" });

const authRouter = new Hono();

const ACCESS_TOKEN_EXPIRY = +(process.env.DA_VMS_ACCESS_TOKEN_EXPIRY_SECS || FIVE_MINUTES);
const REFRESH_TOKEN_EXPIRY = +(process.env.DA_VMS_REFRESH_TOKEN_EXPIRY_SECS || ONE_DAY);
const REFRESH_TOKEN_COOKIE = "da_vms_refresh_token";
const REFRESH_TOKEN_PREFIX = "vms_refresh_tokens";
const REFRESH_TOKEN_USER_PREFIX = "vms_refresh_tokens:user";
const HAS_SESSION_COOKIE = "da_vms_has_session";
const REFRESH_TOKEN_COOKIE_PATH = `${apiPrefix}/vms/auth`;

import type { VmsUserClaimsModel, VmsUserModel } from "../../models/user/vmsUser.model";

/** Build the JWT identity and claims for a given user ID by querying the DB */
async function buildTokenPayload(userId: number) {
  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      firstName: users.firstName,
      lastName: users.lastName,
      enabled: users.enabled,
    })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.enabled, true)));

  if (!user) {
    return null;
  }

  // Fetch alert web user roles
  const webRoles = await db
    .select({ role: roles.role })
    .from(alertWebUserRole)
    .innerJoin(roles, eq(alertWebUserRole.roleId, roles.id))
    .where(eq(alertWebUserRole.userId, userId));

  if (webRoles.length === 0) {
    return null;
  }

  // Fetch alert web user orgs (with org details)
  const webOrgs = await db
    .select({
      orgId: alertWebUserOrg.orgId,
      orgLevel: orgs.orgLevel,
    })
    .from(alertWebUserOrg)
    .innerJoin(orgs, eq(alertWebUserOrg.orgId, orgs.id))
    .where(eq(alertWebUserOrg.userId, userId));

  // Validate no org_level 0 assignments
  if (webOrgs.some(o => o.orgLevel === 0)) {
    logger.warn(`user ${userId} has org_level 0 assignments`);
    return null;
  }

  const orgIds = webOrgs.map(o => o.orgId);

  // Use the same access predicate as the read path
  // guarantees the user has at least one site to view
  const hasSite = await userHasAnyVmsSite(userId, orgIds);
  if (!hasSite) {
    return null;
  }

  const identity: VmsUserModel = {
    userId: user.id,
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
  };

  const claims: VmsUserClaimsModel = {
    roles: webRoles.map(r => r.role),
    orgIds,
  };

  return { identity, claims };
}

async function createAccessToken(identity: VmsUserModel, claims: VmsUserClaimsModel, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  return sign(
    {
      jti: crypto.randomUUID(),
      identity,
      userClaims: claims,
      type: "access",
      iat,
      nbf: iat,
      exp: iat + ACCESS_TOKEN_EXPIRY,
    },
    process.env.DA_JWT_SECRET_KEY,
    "HS256",
  );
}

function generateRefreshToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(raw).digest("hex");
  return { raw, hash };
}

function hashRefreshToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

async function storeRefreshToken(userId: number, hash: string, ttlSeconds: number) {
  const tokenKey = `${REFRESH_TOKEN_PREFIX}:${hash}`;
  const userSetKey = `${REFRESH_TOKEN_USER_PREFIX}:${userId}`;

  // Lazy cleanup: remove stale hashes from the user set
  const existingHashes = await redis.smembers(userSetKey);
  if (existingHashes.length > 0) {
    const existChecks = await Promise.all(existingHashes.map(h => redis.exists(`${REFRESH_TOKEN_PREFIX}:${h}`)));
    const staleHashes = existingHashes.filter((_, i) => !existChecks[i]);
    if (staleHashes.length > 0) {
      await redis.srem(userSetKey, ...staleHashes);
    }
  }

  // Store the new token and add to user set
  await Promise.all([redis.set(tokenKey, JSON.stringify({ userId })), redis.sadd(userSetKey, hash)]);
  // Set TTLs
  await Promise.all([redis.expire(tokenKey, ttlSeconds), redis.expire(userSetKey, ttlSeconds)]);
}

async function lookupRefreshToken(hash: string): Promise<{ userId: number } | null> {
  const data = await redis.get(`${REFRESH_TOKEN_PREFIX}:${hash}`);
  if (!data) {
    return null;
  }
  return JSON.parse(data) as { userId: number };
}

async function revokeRefreshToken(hash: string, userId: number) {
  await Promise.all([redis.del(`${REFRESH_TOKEN_PREFIX}:${hash}`), redis.srem(`${REFRESH_TOKEN_USER_PREFIX}:${userId}`, hash)]);
}

async function revokeAllRefreshTokens(userId: number) {
  const userSetKey = `${REFRESH_TOKEN_USER_PREFIX}:${userId}`;
  const hashes = await redis.smembers(userSetKey);
  if (hashes.length > 0) {
    await Promise.all(hashes.map(h => redis.del(`${REFRESH_TOKEN_PREFIX}:${h}`)));
  }
  await redis.del(userSetKey);
}

authRouter.post(
  "/login",
  zValidator(
    "json",
    z.object({
      username: z.string().min(1),
      password: z.string().min(1),
    }),
  ),
  async c => {
    const { username, password } = c.req.valid("json");

    try {
      // Find enabled user by username
      const [user] = await db
        .select({
          id: users.id,
          username: users.username,
          firstName: users.firstName,
          lastName: users.lastName,
          password: users.password,
        })
        .from(users)
        .where(and(eq(users.username, username), eq(users.enabled, true)));

      if (!user) {
        logger.warn(`login failure: enabled user not found for username=${username}`);
        return c.json({ errorMessage: "invalid login credentials" }, 401);
      }

      // Verify password (supports bcrypt, argon2, and legacy sha512_crypt)
      const passwordValid = await verifyPassword(password, user.password);
      if (!passwordValid) {
        logger.warn(`login failure: failed password check for username=${username}`);
        return c.json({ errorMessage: "invalid login credentials" }, 401);
      }

      // Build token payload (roles, orgs, etc.)
      const payload = await buildTokenPayload(user.id);
      if (!payload) {
        logger.warn(`login failure: no roles or no site/group access configured for username=${username}`);
        return c.json({ errorMessage: "User not configured with access to any Sites or Groups for Alert Web Interface" }, 401);
      }
      const { identity, claims } = payload;

      const accessToken = await createAccessToken(identity, claims);
      const { raw, hash } = generateRefreshToken();
      await storeRefreshToken(identity.userId, hash, REFRESH_TOKEN_EXPIRY);

      logger.info(`login success for user ${username} with roles=${claims.roles}`);

      setCookie(c, REFRESH_TOKEN_COOKIE, raw, {
        httpOnly: true,
        secure: true,
        sameSite: "Strict",
        path: REFRESH_TOKEN_COOKIE_PATH,
        maxAge: REFRESH_TOKEN_EXPIRY,
      });

      setCookie(c, HAS_SESSION_COOKIE, "1", {
        httpOnly: false,
        secure: true,
        sameSite: "Strict",
        path: "/",
        maxAge: REFRESH_TOKEN_EXPIRY,
      });

      return c.json({ accessToken });
    } catch (error) {
      logger.error("error encountered in user login", error);
      return c.json({ errorMessage: "error encountered in user login" }, 500);
    }
  },
);

authRouter.post("/refresh", async c => {
  try {
    const rawToken = getCookie(c, REFRESH_TOKEN_COOKIE);
    if (!rawToken) {
      return c.json({ errorMessage: "missing refresh token" }, 401);
    }

    const hash = hashRefreshToken(rawToken);
    const tokenData = await lookupRefreshToken(hash);
    if (!tokenData) {
      return c.json({ errorMessage: "invalid or expired refresh token" }, 401);
    }

    // Re-fetch identity and claims from DB so changes are picked up
    const payload = await buildTokenPayload(tokenData.userId);
    if (!payload) {
      logger.warn(`refresh failure: user ${tokenData.userId} no longer has valid roles or site/group access`);
      return c.json({ errorMessage: "User not configured with access to any Sites or Groups for Alert Web Interface" }, 401);
    }
    const { identity, claims } = payload;

    const accessToken = await createAccessToken(identity, claims);

    logger.info(`access token refreshed for user ${identity.username}`);

    return c.json({ accessToken });
  } catch (error) {
    logger.error("error encountered refreshing token", error);
    return c.json({ errorMessage: "error encountered refreshing token" }, 500);
  }
});

authRouter.post("/logout", async c => {
  let allSessions = false;
  try {
    const body = await c.req.json();
    allSessions = body?.allSessions === true;
  } catch {
    // No body or invalid JSON — default to single-session logout
  }

  const rawToken = getCookie(c, REFRESH_TOKEN_COOKIE);

  if (rawToken) {
    const hash = hashRefreshToken(rawToken);
    const tokenData = await lookupRefreshToken(hash);
    if (tokenData) {
      if (allSessions) {
        await revokeAllRefreshTokens(tokenData.userId);
        logger.info(`all sessions revoked for user ${tokenData.userId}`);
      } else {
        await revokeRefreshToken(hash, tokenData.userId);
      }
    }
  }

  deleteCookie(c, REFRESH_TOKEN_COOKIE, {
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    path: REFRESH_TOKEN_COOKIE_PATH,
  });
  deleteCookie(c, HAS_SESSION_COOKIE, {
    secure: true,
    sameSite: "Strict",
    path: "/",
  });

  return c.json({ message: "logged out" });
});

export default authRouter;
