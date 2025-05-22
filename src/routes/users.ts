import { zValidator } from "@hono/zod-validator";
import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../db";
import { userOrgRoles, users } from "../db/schema";
import { zQueryBool, zQueryId } from "../util/types.ts";

const verboseQuery = z.object({ verbose: zQueryBool.optional() });

const usersRouter = new Hono();

const listValidator = z.object({
  orgId: zQueryId,
  includeSubOrgs: zQueryBool.optional(),
  includeDisabled: zQueryBool.optional(),
});

usersRouter.get("/", zValidator("query", listValidator), async c => {
  const { orgId, includeSubOrgs, includeDisabled } = c.req.valid("query");

  const conditions = [];

  if (includeSubOrgs) {
    // TODO: add sub orgs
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
      orgId: userOrgRoles.orgId,
      ...(includeDisabled ? { enabled: users.enabled } : {}),
    })
    .from(users)
    .leftJoin(userOrgRoles, eq(users.id, userOrgRoles.userId))
    .where(and(...conditions))
    .orderBy(users.id);

  const result = await baseQuery;
  return c.json(result);
});

usersRouter.get("/:id", zValidator("query", verboseQuery), async c => {
  const { id } = c.req.param();
  // TODO: Check if the user has access to the org of the existing user

  const verbose = c.req.valid("query")?.verbose;
  if (verbose) {
    const user = await db.query.users.findFirst({
      where: eq(users.id, +id),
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
      throw new HTTPException(404, { message: "User not found" });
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
    .where(eq(users.id, +id))
    .limit(1);
  if (!user) {
    throw new HTTPException(404, { message: "User not found" });
  }
  return c.json(user);
});

export default usersRouter;
export type UsersRouter = typeof usersRouter;
