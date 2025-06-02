import { zValidator } from "@hono/zod-validator";
import { type SQL, and, eq, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod/v4";

import { db } from "../db";
import { orgs } from "../db/schemas/orgs";
import { userOrgRoles } from "../db/schemas/userOrgRoles";
import { defaultReturningUserColumns, userCreateDtoSchema, userUpdateDtoSchema, users } from "../db/schemas/users";
import { populateDateUpdates } from "../db/utils";
import { ROOT_ORG_ID, canAccessOrg } from "../guards/orgAccess";
import { canAccessUser, canModifyUser } from "../guards/userAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";
import { zQueryBool, zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "USER-ROUTER" });
const usersRouter = new Hono<{ Variables: ValidatedVariables }>();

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
    const orgAccess = await canAccessOrg(orgId, c.var.user.entryOrgId);
    if (!orgAccess) {
      return c.json({ message: "Forbidden" }, 403);
    }

    const [user] = await db.insert(users).values(newUser).returning(defaultReturningUserColumns);

    if (!user) {
      return c.json({ message: "Failed to create user" }, 500);
    }

    const [userOrgRole] = await db.insert(userOrgRoles).values({ userId: user.id, orgId, roleId }).returning({
      id: userOrgRoles.id,
      orgId: userOrgRoles.orgId,
      userId: userOrgRoles.userId,
      roleId: userOrgRoles.roleId,
    });

    if (!userOrgRole) {
      return c.json({ message: "Failed to add user to organisation" }, 500);
    }

    logger.info(`Created user ${user.id} in org ${orgId} with role ${roleId}`);

    // Return extended info about the user, should match GET /:userId with verbose=true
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
      includeSubOrgs: zQueryBool.optional(),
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
    const orgAccess = await canAccessOrg(orgId, c.var.user.entryOrgId);
    if (!orgAccess) {
      return c.json({ message: "Forbidden" }, 403);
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
    logger.debug(`Found ${result.length} users`);
    return c.json(result);
  },
);

// Show details of a single user
usersRouter.get(
  "/:userId",
  zValidator("param", z.object({ userId: zQueryId })),
  zValidator("query", z.object({ verbose: zQueryBool.optional() })),
  checkPermissions([Resource.User, Permissions.Read], true),
  async c => {
    const { userId } = c.req.valid("param");
    const isSelf = userId === c.var.user.userId;

    const canAccess = isSelf || (await canAccessUser(userId, c.var.user.entryOrgId, true));
    if (!canAccess) {
      return c.json({ message: "Forbidden" }, 403);
    }

    const verbose = c.req.valid("query")?.verbose;
    if (verbose) {
      const user = await db.query.users.findFirst({
        where: eq(users.id, userId),
        columns: {
          // Strip out sensitive fields
          password: false,
          totpSecret: false,
          totpVerified: false,
          meta: isSelf ? undefined : false, // Users should only be able to see their own metadata
        },
        with: {
          userOrgRoles: {
            columns: {},
            with: {
              org: { columns: { id: true } },
              role: { columns: { id: true } },
            },
          },
        },
      });
      if (!user) {
        return c.json({ message: "User not found" }, 404);
      }
      // Filter out user roles based on the org access
      user.userOrgRoles = user.userOrgRoles.filter(role => role.org.id === c.var.user.entryOrgId);
      // Adjust the org roles response a bit
      return c.json({ ...user, userOrgRoles: user.userOrgRoles.map(role => ({ orgId: role.org.id, roleId: role.role.id })) });
    }

    // Non-verbose response only shows minimal information
    const [user] = await db
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        created: users.created,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) {
      return c.json({ message: "User not found" }, 404);
    }
    return c.json(user);
  },
);

// Update a user
usersRouter.put(
  "/:userId",
  zValidator("param", z.object({ userId: zQueryId })),
  zValidator("json", userUpdateDtoSchema.strict()),
  checkPermissions([Resource.User, Permissions.Update], true),
  async c => {
    const { userId } = c.req.valid("param");
    const isSelf = userId === c.var.user.userId;

    const canModify = isSelf || (await canModifyUser(userId, c.var.user.entryOrgId));

    if (!canModify) {
      return c.json({ message: "Forbidden" }, 403);
    }

    const updateDto = c.req.valid("json");

    // Some adjustments around enabling/disabling accounts
    if (isSelf && updateDto.enabled === true) {
      return c.json({ message: "You cannot enable your own account" }, 403);
    }

    const updateResult = await db
      .update(users)
      .set({ ...updateDto, disabledDate: populateDateUpdates(updateDto.enabled) })
      .where(eq(users.id, userId))
      .returning({ ...defaultReturningUserColumns, ...(isSelf ? { meta: users.meta } : {}) });

    if (updateResult.length === 1) {
      return c.json(updateResult[0]);
    }

    return c.json({ message: "Error updating user" }, 500);
  },
);

export default usersRouter;
