import { zValidator } from "@hono/zod-validator";
import { eq, getTableColumns } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../db";
import { users } from "../db/schema";
import { zQueryBool } from "../util/types.ts";

const verboseQuery = z.object({
  verbose: zQueryBool.optional(),
});

const usersRouter = new Hono();

usersRouter.get("/", async c => {
  const result = await db.select().from(users);
  return c.json(result);
});

usersRouter.get("/:id", zValidator("query", verboseQuery), async c => {
  const { id } = c.req.param();
  const verbose = c.req.valid("query")?.verbose;
  if (verbose) {
    // Verbose response returns all fields except sensitive fields
    const { password, totpSecret, ...visibleColumns } = getTableColumns(users);
    const result = await db
      .select({ ...visibleColumns })
      .from(users)
      .where(eq(users.id, +id));
    if (!result?.[0]) {
      throw new HTTPException(404, { message: "User not found" });
    }
    return c.json(result[0]);
  }

  // Non-verbose response only shows minimal information
  const result = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
      created: users.created,
    })
    .from(users)
    .where(eq(users.id, +id));
  if (!result?.[0]) {
    throw new HTTPException(404, { message: "User not found" });
  }
  return c.json(result[0]);
});

export default usersRouter;
export type UsersRouter = typeof usersRouter;
