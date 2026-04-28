import { z } from "@hono/zod-openapi";
import { zValidator } from "@hono/zod-validator";
import { union, without } from "es-toolkit/array";
import { Hono } from "hono";

import { getRoleList, getRoleMap, moveUserOrgRoles, removeUserOrgRoles, updateOrgRoles } from "../db/queries/roles";
import { forceLogout } from "../db/queries/user";
import { logEditUserActivity } from "../elastic/userActivity";
import { canAccessOrg } from "../guards/orgAccess";
import { canAccessUser } from "../guards/userAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { Permissions, Resource } from "../models/user/permissions";
import { canAssignRoles, isWebRole, UserRole, UserRoleEnum } from "../models/user/userRole.enum";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "ROLES-ROUTER" });
const rolesRouter = new Hono<{ Variables: ValidatedVariables }>();

// Show roles of a single user
rolesRouter.get(
  "/:userId",
  zValidator("param", z.object({ userId: zQueryId })),
  checkPermissions([Resource.User, Permissions.Read], true),
  async c => {
    const { userId } = c.req.valid("param");

    const canAccess = await canAccessUser(userId, c, true);
    if (!canAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const roleMap = await getRoleMap(userId, c.var.claims.entryOrgId);
    if (!roleMap) {
      logger.info(`No roles for userId=${userId} found`);
      return c.json({ errorMessage: "User not found" }, 404);
    }

    return c.json(roleMap);
  },
);

// Remove all roles for a single user and org combo
rolesRouter.delete(
  "/:userId/:orgId",
  zValidator("param", z.object({ userId: zQueryId, orgId: zQueryId })),
  checkPermissions([Resource.User, Permissions.Delete], true),
  async c => {
    const { userId, orgId } = c.req.valid("param");
    addLogContext(c, { orgId });

    // In this case, we're modifying the user at the org-level, rather than across all entry points, so canAccessUser is sufficient
    const canAccess = await canAccessUser(userId, c, true);
    if (!canAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      const res = await removeUserOrgRoles(userId, orgId);
      if (!res.length) {
        return c.json({ errorMessage: "No roles found" }, 404);
      }
      logger.info(`Removed roles [${res.map(r => r.roleId)}] for userId=${userId} and orgId=${orgId}`);

      // Enforce logout as the user's permissions have changed
      forceLogout(userId).catch(err => {
        logger.warn(err);
        logger.warn(`Failed to enforce logout for userId=${userId}`);
      });

      return c.json({ rolesRemoved: res.length });
    } catch (e) {
      logger.error(`Failed to remove roles for userId=${userId} and orgId=${orgId}: ${e}`);
      return c.json({ errorMessage: "Failed to remove roles" }, 500);
    }
  },
);

// Update the rules for a given user and org combo, replacing their existing roles with the roles from the list
rolesRouter.put(
  ":userId/:orgId",
  zValidator("param", z.object({ userId: zQueryId, orgId: zQueryId })),
  zValidator(
    "json",
    z
      .array(UserRoleEnum)
      .refine(r => !r.some(role => isWebRole(role)), { message: "Web roles cannot be assigned at an org level" })
      .refine(r => r.includes(UserRole.Default), { message: "Default role is required" }),
  ),
  checkPermissions([Resource.User, Permissions.Update], true),
  async c => {
    const { userId, orgId } = c.req.valid("param");
    addLogContext(c, { orgId });

    const roles = c.req.valid("json");

    const canAccess = await canAccessUser(userId, c, true);
    if (!canAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const currentRoles = (await getRoleList(userId, orgId)) ?? [];
    const rolesToRemove = currentRoles.filter(r => !roles.includes(r));
    const rolesToAdd = roles.filter(r => !currentRoles.includes(r));
    const rolesToChange = rolesToRemove.concat(rolesToAdd);
    const resultantRoles = without(union(currentRoles, roles), ...rolesToRemove);

    if (!rolesToChange.length) {
      return c.json({ rolesChanged: 0 });
    }

    const canChangeRoles = canAssignRoles(rolesToChange, c.var.claims.roles);
    if (!canChangeRoles) {
      return c.json({ errorMessage: "Your permissions do not allow you to assign one or more of these roles to user" }, 403);
    }

    try {
      const results = await updateOrgRoles(userId, orgId, rolesToRemove, rolesToAdd);
      logger.info(
        `Updated roles for userId=${userId} and orgId=${orgId}: Removed roles with ids [${results.removedEntries.join()}]; Added roles with ids [${results.addedEntries.join()}]`,
      );
    } catch (e) {
      logger.error(`Failed to update roles for userId=${userId} and orgId=${orgId}: ${e}`);
      return c.json({ errorMessage: "Failed to move roles" }, 500);
    }

    logEditUserActivity(
      userId,
      {
        byUserId: c.var.user.userId,
        byUsername: c.var.user.username,
        byEntryOrgId: c.var.claims.entryOrgId,
        orgId,
        activityDetail: {
          entryOrg: {
            entryOrgId: orgId,
            roles: resultantRoles,
          },
          entryOrgOld: {
            entryOrgId: orgId,
            roles: currentRoles,
          },
        },
      },
      logger,
    );

    // Enforce logout as the user's roles have changed
    forceLogout(userId).catch(err => {
      logger.warn(err);
      logger.warn(`Failed to enforce logout for userId=${userId}`);
    });

    return c.json({ rolesChanged: rolesToChange.length });
  },
);

// Move all roles for the given user from the source organization to the destination
rolesRouter.patch(
  "/:userId",
  zValidator("param", z.object({ userId: zQueryId })),
  zValidator("json", z.object({ sourceOrgId: ModelIdSchema, destinationOrgId: ModelIdSchema })),
  checkPermissions([Resource.User, Permissions.Update], true),
  async c => {
    const { userId } = c.req.valid("param");
    const { sourceOrgId, destinationOrgId } = c.req.valid("json");
    addLogContext(c, { orgId: sourceOrgId });

    // We're modifying the user at the org-level, so the authenticated user must have access to the user, the source org and the destination org
    const canAccessResources =
      (await canAccessUser(userId, c, true)) && (await canAccessOrg(sourceOrgId, c)) && (await canAccessOrg(destinationOrgId, c));

    if (!canAccessResources) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const existingRoles = await getRoleList(userId, destinationOrgId);
    if (existingRoles?.length) {
      return c.json({ errorMessage: "User already exists in destination org" }, 409);
    }

    const sourceRoles = await getRoleList(userId, sourceOrgId);
    if (!sourceRoles?.length) {
      return c.json({ errorMessage: "No roles found" }, 404);
    }

    if (!canAssignRoles(sourceRoles, c.var.claims.roles)) {
      return c.json({ errorMessage: "Your permissions do not allow you to assign one or more of these roles to user" }, 403);
    }

    try {
      const res = await moveUserOrgRoles(userId, sourceOrgId, destinationOrgId);
      if (!res.length) {
        return c.json({ errorMessage: "No roles found" }, 404);
      }
      logger.info(
        `Moved roles [${res.map(r => r.roleId)}] for userId=${userId} and from orgId=${sourceOrgId} to orgId=${destinationOrgId}`,
      );

      // Enforce logout as the user's permissions have changed
      forceLogout(userId).catch(err => {
        logger.warn(err);
        logger.warn(`Failed to enforce logout for userId=${userId}`);
      });

      const combinedRoles = union(sourceRoles, existingRoles ?? []);

      logEditUserActivity(
        userId,
        {
          byUserId: c.var.user.userId,
          byUsername: c.var.user.username,
          byEntryOrgId: c.var.claims.entryOrgId,
          orgId: destinationOrgId,
          activityDetail: {
            entryOrg: {
              entryOrgId: destinationOrgId,
              roles: combinedRoles,
            },
            entryOrgOld: {
              entryOrgId: sourceOrgId,
              roles: sourceRoles,
            },
          },
        },
        logger,
      );

      return c.json({ rolesMoved: res.length });
    } catch (e) {
      logger.error(`Failed to move roles for userId=${userId} from orgId=${sourceOrgId} to orgId=${destinationOrgId}: ${e}`);
      return c.json({ errorMessage: "Failed to move roles" }, 500);
    }
  },
);

export default rolesRouter;
