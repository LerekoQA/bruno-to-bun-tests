import { OpenAPIHono, z } from "@hono/zod-openapi";
import { zValidator } from "@hono/zod-validator";
import { and, eq, type SQL, sql } from "drizzle-orm";

import { db } from "../db";
import { updateOrgRoles } from "../db/queries/roles";
import { deleteUserWithRoles, forceLogout, getUserById } from "../db/queries/user";
import { updateWebRoles } from "../db/queries/webRoles";
import { orgs } from "../db/schemas/orgs";
import { userOrgRoles } from "../db/schemas/userOrgRoles";
import { defaultReturningUserColumns, userCreateDtoSchema, users, userUpdateDtoSchema } from "../db/schemas/users";
import { lower, populateDateUpdates } from "../db/utils";
import { indexUserActivity } from "../elastic";
import { createAddUserActivity, createDeleteUserActivity, logEditUserActivity } from "../elastic/userActivity";
import { canAccessOrg } from "../guards/orgAccess";
import { ROOT_ORG_ID } from "../guards/shared";
import { canAccessUser, canModifyUser } from "../guards/userAccess";
import { checkPermissions, testPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { Permissions, Resource } from "../models/user/permissions";
import { isWebRole, UserRole, UserRoleEnum } from "../models/user/userRole.enum";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { passwordValidationMessage, validatePassword } from "../util/password";
import { isWhitelistedTestEmail } from "../util/tests";
import { getRecordDiff } from "../util/types";
import { hashPassword } from "../util/verifyPassword";
import { zQueryBool, zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "USER-ROUTER" });
const usersRouter = new OpenAPIHono<{ Variables: ValidatedVariables }>();

usersRouter.post(
  "/",
  zValidator(
    "json",
    userCreateDtoSchema.strict().extend({
      orgId: ModelIdSchema,
      roles: z
        .array(UserRoleEnum)
        .refine(r => r.every(role => !isWebRole(role)), { message: "All roles must be non-web roles" })
        .refine(r => r.includes(UserRole.Default), { message: "Default role is required" }),
      webRoles: z.array(UserRoleEnum).refine(r => r.every(role => isWebRole(role)), { message: "All roles must be web roles" }),
    }),
  ),
  checkPermissions([Resource.User, Permissions.Create]),
  async c => {
    const { orgId, roles, webRoles, password, ...newUser } = c.req.valid("json");
    const currentUser = c.var.user;
    const currentUserClaims = c.var.claims;
    addLogContext(c, { orgId });

    // Check that the current user has access to the target org
    const orgAccess = await canAccessOrg(orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden: No access to the specified organization" }, 403);
    }

    // Check password strength
    const passwordValidationResult = validatePassword(password);
    if (!passwordValidationResult.valid) {
      return c.json({ errorMessage: passwordValidationMessage }, 400);
    }

    // Check that the target org is enabled
    const [organisation] = await db
      .select()
      .from(orgs)
      .where(and(eq(orgs.id, orgId), eq(orgs.enabled, true)));
    if (!organisation) {
      return c.json({ errorMessage: "Organization not found or disabled" }, 404);
    }

    // Check if username already exists (case-insensitive)
    const [existingUser] = await db
      .select()
      .from(users)
      .where(eq(lower(users.username), newUser.username.toLowerCase()))
      .limit(1);

    if (existingUser) {
      return c.json({ errorMessage: "Username already in use" }, 409);
    }

    const currentUserRoles = currentUserClaims.roles;
    // Every role from roles array should be present in current user roles array, unless the user is a sysadmin
    const canAssignRoles = currentUserRoles.includes(UserRole.SysAdmin) || roles.every(role => currentUserRoles.includes(role));
    if (!canAssignRoles) {
      return c.json({ errorMessage: "User cannot assign roles they don't have" }, 403);
    }

    const hashedPassword = await hashPassword(password);

    const [user] = await db
      .insert(users)
      .values({
        ...newUser,
        password: hashedPassword,
        enabled: true,
      })
      .returning(defaultReturningUserColumns);

    if (!user) {
      return c.json({ errorMessage: "Failed to create user" }, 500);
    }

    try {
      await updateOrgRoles(user.id, orgId, [], roles);
      await updateWebRoles(user.id, [], webRoles);
    } catch (error) {
      logger.error("Failed to update user roles", { error });
      await db.delete(users).where(eq(users.id, user.id));
      return c.json({ errorMessage: "Failed to assign user roles" }, 500);
    }

    logger.info(`Created user ${user.id} in org ${orgId}, with roles: ${roles} and web roles: ${webRoles}`);

    // Fire-and-forget: log the user activity
    indexUserActivity(
      ...createAddUserActivity({
        byUserId: currentUser.userId,
        byUsername: currentUser.username,
        byEntryOrgId: currentUser.entryOrgId,
        orgId: orgId,
        orgName: organisation.name,
        userId: user.id,
        username: user.username,
        activityDetail: {
          username: user.username,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          contactNumber: user.contactNumber,
          roles,
          enabled: user.enabled,
          jobDescription: user.jobDescription,
          alertWebRoles: webRoles,
        },
      }),
    ).catch(err => logger.warn(err));

    return c.json(user, 201);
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
    addLogContext(c, { orgId });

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
      conditions.push(eq(users.enabled, true));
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
    // We can assume that anyone with write permission is allowed to also see restricted columns
    const { success: isAdmin } = testPermissions([Resource.User, Permissions.Update], c.var.claims.roles);
    const user = await getUserById(userId, isSelf, isAdmin);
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
    addLogContext(c, { userId });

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

    const currentDetails = await getUserById(userId);
    if (!currentDetails) {
      return c.json({ errorMessage: "User not found" }, 404);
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

      const activityDetail = getRecordDiff(currentDetails, updateDto);
      logEditUserActivity(
        userId,
        {
          byUserId: c.var.user.userId,
          byUsername: c.var.user.username,
          byEntryOrgId: c.var.claims.entryOrgId,
          orgId: c.var.claims.entryOrgId,
          activityDetail,
        },
        logger,
      );

      return c.json({ message: "User updated" });
    } catch (err) {
      logger.warn(err);
      return c.json({ errorMessage: "Error updating user" }, 500);
    }
  },
);

usersRouter.delete(
  "/:userId",
  zValidator("param", z.object({ userId: zQueryId })),
  checkPermissions([Resource.User, Permissions.Delete], true),
  async c => {
    const { userId } = c.req.valid("param");
    addLogContext(c, { userId });

    // Authorize caller based on their email retrieved from DB using JWT identity
    const callerUserId = c.var.user.userId;
    const [caller] = await db.select({ email: users.email }).from(users).where(eq(users.id, callerUserId)).limit(1);

    if (!caller || !isWhitelistedTestEmail(caller.email)) {
      logger.warn(`User ${callerUserId} is not authorized to delete user ${userId}`);
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const canModify = await canModifyUser(userId, c);

    if (!canModify) {
      logger.warn(`User ${callerUserId} is not authorized to delete user ${userId}`);
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const userToDelete = await getUserById(userId);

    if (!userToDelete) {
      return c.json({ errorMessage: "User not found" }, 404);
    }

    // Allow only test users to be deleted
    if (!isWhitelistedTestEmail(userToDelete.email)) {
      return c.json({ errorMessage: "Forbidden: only testing users can be removed" }, 403);
    }

    try {
      await deleteUserWithRoles(userId);
      logger.info(`Removed user: ${userId}`);
    } catch (error) {
      logger.error(error);
      return c.json({ errorMessage: `Error deleting user: ${userId}` }, 500);
    }

    // Fire-and-forget: log the user activity
    indexUserActivity(
      ...createDeleteUserActivity({
        byUserId: c.var.user.userId,
        byUsername: c.var.user.username,
        byEntryOrgId: c.var.user.entryOrgId,
        orgId: c.var.user.entryOrgId,
        userId: userToDelete.id,
        username: userToDelete.username,
        activityDetail: {
          userId: userToDelete.id,
          username: userToDelete.username,
          firstName: userToDelete.firstName,
          lastName: userToDelete.lastName,
          email: userToDelete.email,
          contactNumber: userToDelete.contactNumber,
          enabled: userToDelete.enabled,
          jobDescription: userToDelete.jobDescription,
          roles: [], // User can belong to multiple orgs, so we don't log roles
        },
      }),
    ).catch(err => logger.warn(err));

    return c.body(null);
  },
);

export default usersRouter;
