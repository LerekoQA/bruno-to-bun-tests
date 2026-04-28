import { z } from "@hono/zod-openapi";
import { zValidator } from "@hono/zod-validator";
import { union, without } from "es-toolkit/array";
import { Hono } from "hono";

import { userExists } from "../db/queries/user";
import { getWebRoleList, updateWebRoles } from "../db/queries/webRoles";
import { logEditUserActivity } from "../elastic/userActivity";
import { canAccessUser, canModifyUser } from "../guards/userAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { Permissions, Resource } from "../models/user/permissions";
import { isWebRole, UserRole, UserRoleEnum } from "../models/user/userRole.enum";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "WEB-ROLES-ROUTER" });
const webRolesRouter = new Hono<{ Variables: ValidatedVariables }>();

// Show roles of a single user
webRolesRouter.get(
  "/:userId",
  zValidator("param", z.object({ userId: zQueryId })),
  checkPermissions([Resource.User, Permissions.Read], true),
  async c => {
    const { userId } = c.req.valid("param");

    const canAccess = await canAccessUser(userId, c, true);
    if (!canAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const canFindUser = await userExists(userId);
    if (!canFindUser) {
      return c.json({ errorMessage: "User not found" }, 404);
    }

    const roleList = await getWebRoleList(userId);
    return c.json(roleList);
  },
);

// Update roles for a given user, replacing their existing roles with the roles from the list
webRolesRouter.put(
  ":userId",
  zValidator("param", z.object({ userId: zQueryId })),
  zValidator(
    "json",
    z.array(UserRoleEnum).refine(r => r.every(role => isWebRole(role)), { message: "All roles must be web roles" }),
  ),
  checkPermissions([Resource.User, Permissions.Update], true),
  async c => {
    const { userId } = c.req.valid("param");
    addLogContext(c, { userId });

    const roles = c.req.valid("json");

    // Web roles are not scoped to the org level, so we need to ensure the user can modify the user
    const canAccess = await canModifyUser(userId, c);
    if (!canAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    // Some roles are mutually exclusive
    if (roles.includes(UserRole.WebMuteControls) && roles.includes(UserRole.WebMuteOneHour)) {
      return c.json({ errorMessage: `cannot assign roles ${UserRole.WebMuteControls} and ${UserRole.WebMuteOneHour}` }, 400);
    }

    const currentRoles = (await getWebRoleList(userId)) ?? [];
    const rolesToRemove = currentRoles.filter(r => !roles.includes(r));
    const rolesToAdd = roles.filter(r => !currentRoles.includes(r));
    const rolesToChange = rolesToRemove.concat(rolesToAdd);
    const resultantRoles = without(union(currentRoles, roles), ...rolesToRemove);

    if (!rolesToChange.length) {
      return c.json({ rolesChanged: 0 });
    }

    try {
      const results = await updateWebRoles(userId, rolesToRemove, rolesToAdd);
      logger.info(
        `Updated web roles for userId=${userId}: Removed roles with ids [${results.removedEntries.join()}]; Added roles with ids [${results.addedEntries.join()}]`,
      );
    } catch (e) {
      logger.error(`Failed to update roles for userId=${userId}: ${e}`);
      return c.json({ errorMessage: "Failed to move roles" }, 500);
    }

    logEditUserActivity(
      userId,
      {
        byUserId: c.var.user.userId,
        byUsername: c.var.user.username,
        byEntryOrgId: c.var.claims.entryOrgId,
        orgId: c.var.claims.entryOrgId,
        activityDetail: {
          alertWebRoles: resultantRoles,
          alertWebRolesOld: currentRoles,
        },
      },
      logger,
    );

    return c.json({ rolesChanged: rolesToChange.length });
  },
);

export default webRolesRouter;
