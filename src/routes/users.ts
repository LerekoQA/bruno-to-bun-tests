import { zValidator } from "@hono/zod-validator";
import { and, eq, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod/v4";

import { db } from "../db";
import { orgs, userOrgRoles, users } from "../db/schema";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ROOT_ORG_ID, canAccessOrg } from "../middleware/orgAccess";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";
import { zQueryBool, zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "USER-ROUTER" });
const usersRouter = new Hono<{ Variables: ValidatedVariables }>();

const listValidator = z.object({
  orgId: zQueryId,
  includeSubOrgs: zQueryBool.optional(),
  includeDisabled: zQueryBool.optional(),
});

usersRouter.get(
  "/",
  zValidator("query", listValidator),
  // Listing all users on the org requires read access to the org as well as user read access
  checkPermissions([Resource.User, Permissions.Read], [Resource.Org, Permissions.Read]),
  async c => {
    const { orgId, includeSubOrgs, includeDisabled } = c.req.valid("query");
    const orgAccess = await canAccessOrg(orgId, c.var.user.entryOrgId);
    if (!orgAccess) {
      return c.json({ message: "Forbidden" }, 403);
    }

    const conditions = [];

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
        created: users.created,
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

usersRouter.get(
  "/:userId",
  zValidator("query", z.object({ verbose: zQueryBool.optional() })),
  checkPermissions([Resource.User, Permissions.Read]),
  async c => {
    const userId = +c.req.param().userId;
    // TODO: Check if the user has access to the org of the existing user

    const verbose = c.req.valid("query")?.verbose;
    if (verbose) {
      const user = await db.query.users.findFirst({
        where: eq(users.id, userId),
        columns: { password: false, totpSecret: false },
        with: {
          userOrgRoles: {
            columns: {},
            with: {
              org: { columns: { id: true, name: true } },
              role: { columns: { id: true, role: true } },
            },
          },
        },
      });
      if (!user) {
        return c.json({ message: "User not found" }, 404);
      }
      return c.json(user);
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

export default usersRouter;
