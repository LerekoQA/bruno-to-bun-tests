import { OpenAPIHono, z } from "@hono/zod-openapi";
import { zValidator } from "@hono/zod-validator";
import { type SQL, and, eq, isNull, sql } from "drizzle-orm";

import { db } from "../db";
import { forceLogout } from "../db/queries/user";
import { orgs } from "../db/schemas/orgs";
import { userOrgRoles } from "../db/schemas/userOrgRoles";
import { defaultReturningUserColumns, userCreateDtoSchema, userUpdateDtoSchema, users } from "../db/schemas/users";
import { populateDateUpdates } from "../db/utils";
import { ROOT_ORG_ID, canAccessOrg } from "../guards/orgAccess";
import { canAccessUser, canModifyUser } from "../guards/userAccess";
import { checkPermissions, testPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";
import { zQueryBool, zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "USER-ROUTER" });
const usersRouter = new OpenAPIHono<{ Variables: ValidatedVariables }>();

usersRouter.post(
  "/",
  zValidator(
    "json",
    userCreateDtoSchema.strict().extend({
      orgId: ModelIdSchema,
      roleId: ModelIdSchema,
    }),
  ),
  checkPermissions([Resource.User, Permissions.Create]),
  async c => {
    const { orgId, roleId, ...newUser } = c.req.valid("json");

    // Check that the current user has access to the org
    const orgAccess = await canAccessOrg(orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const [user] = await db.insert(users).values(newUser).returning(defaultReturningUserColumns);

    if (!user) {
      return c.json({ errorMessage: "Failed to create user" }, 500);
    }

    const [userOrgRole] = await db.insert(userOrgRoles).values({ userId: user.id, orgId, roleId }).returning({
      id: userOrgRoles.id,
      orgId: userOrgRoles.orgId,
      userId: userOrgRoles.userId,
      roleId: userOrgRoles.roleId,
    });

    if (!userOrgRole) {
      return c.json({ errorMessage: "Failed to add user to organisation" }, 500);
    }

    logger.info(`Created user ${user.id} in org ${orgId} with role ${roleId}`);

    // Return extended info about the user, should match GET /:userId
    return c.json({ ...user, userOrgRoles: { orgId, roleId } }, 201);
  },
);

// List all users. Must be restricted to a given org via a query parameter
usersRouter.get(
  "/",
  zValidator(
    "query",
    z.object({
      orgId: zQueryId,
      includeSubOrgs: zQueryBool.optional().openapi({ param: { name: "includeSubOrgs" }, example: false }),
      includeDisabled: zQueryBool.optional(),
    }),
  ),
  // Listing all users on the org requires read access to the org as well as user read access
  checkPermissions([
    [Resource.User, Permissions.Read],
    [Resource.Org, Permissions.Read],
  ]),
  async c => {
    const { orgId, includeSubOrgs, includeDisabled } = c.req.valid("query");

    const orgAccess = await canAccessOrg(orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const conditions: SQL[] = [];

    if (includeSubOrgs) {
      if (orgId !== ROOT_ORG_ID) {
        conditions.push(sql`${userOrgRoles.orgId} = ANY ((select ${orgs.id} from ${orgs} where ${orgId} = ANY(${orgs.orgTree})))`);
      }
    } else {
      conditions.push(eq(userOrgRoles.orgId, orgId));
    }

    if (!includeDisabled) {
      conditions.push(eq(users.enabled, true), isNull(users.disabledDate));
    }

    const baseQuery = db
      .selectDistinct({
        id: users.id,
        username: users.username,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        ...(includeDisabled ? { enabled: users.enabled } : {}),
      })
      .from(users)
      .leftJoin(userOrgRoles, eq(users.id, userOrgRoles.userId))
      .where(and(...conditions))
      .orderBy(users.id);

    const result = await baseQuery;
    return c.json(result);
  },
);

// Show details of a single user
usersRouter.get(
  "/:userId",
  zValidator("param", z.object({ userId: zQueryId })),
  checkPermissions([Resource.User, Permissions.Read], true),
  async c => {
    const { userId } = c.req.valid("param");

    const canAccess = await canAccessUser(userId, c, true);
    if (!canAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const isSelf = userId === c.var.user.userId;
    // We can assume that anyone with write permission is allowed to also see metadata
    const isAdmin = testPermissions([Resource.User, Permissions.Update], c.var.claims.roles);

    // Only include meta for self, only include restricted data for admins
    const cols = {
      ...defaultReturningUserColumns,
      ...(isSelf && { meta: users.meta }),
      ...(isAdmin && { totpVerified: users.totpVerified }),
    };

    const [user] = await db.select(cols).from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      return c.json({ errorMessage: "User not found" }, 404);
    }
    return c.json(user);
  },
);

// Update a user
usersRouter.patch(
  "/:userId",
  zValidator("param", z.object({ userId: zQueryId })),
  zValidator("json", userUpdateDtoSchema.strict()),
  checkPermissions([Resource.User, Permissions.Update], true),
  async c => {
    const { userId } = c.req.valid("param");

    const canModify = await canModifyUser(userId, c);
    if (!canModify) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const updateDto = c.req.valid("json");
    const isSelf = userId === c.var.user.userId;

    // Some adjustments around enabling/disabling accounts
    if (isSelf && updateDto.enabled !== undefined) {
      return c.json({ errorMessage: "You cannot enable/disable your own account" }, 403);
    }

    // Check if username is unique only if it changed
    if (updateDto.username) {
      const [current] = await db.select({ username: users.username }).from(users).where(eq(users.id, userId)).limit(1);

      if (!current) {
        return c.json({ errorMessage: "User not found" }, 404);
      }

      if (updateDto.username !== current.username) {
        const userCount = await db.$count(users, eq(users.username, updateDto.username));
        if (userCount > 0) {
          return c.json({ errorMessage: "Username already exists" }, 400);
        }
      }
    }

    try {
      await db
        .update(users)
        .set({ ...updateDto, disabledDate: populateDateUpdates(updateDto.enabled) })
        .where(eq(users.id, userId));

      if (updateDto.enabled !== undefined) {
        // Enforce logout as the user's enabled status has changed
        forceLogout(userId).catch(err => {
          logger.warn(err);
          logger.warn(`Failed to enforce logout for userId=${userId}`);
        });
      }

      return c.json({ message: "User updated" });
    } catch (err) {
      logger.warn(err);
      return c.json({ errorMessage: "Error updating user" }, 500);
    }
  },
);

export default usersRouter;
