import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getVmsUserProfile } from "../../db/queries/user";
import { canVmsAccessUser } from "../../guards/vmsAccess";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { VmsUserProfileSchema } from "../../models/user/vmsUser.model";
import { logger as baseLogger } from "../../util/logger";
import { zQueryId } from "../../util/zodHelpers";

const logger = baseLogger.child({ label: "VMS-USERS" });

const usersRouter = new Hono<{ Variables: VmsValidatedVariables }>();

usersRouter.get("/:userId", zValidator("param", z.object({ userId: zQueryId })), async c => {
  const { userId: requesterId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { userId } = c.req.valid("param");

  try {
    const canAccess = await canVmsAccessUser(userId, requesterId, orgIds);
    if (!canAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const user = await getVmsUserProfile(userId);
    if (!user) {
      return c.json({ errorMessage: "User not found" }, 404);
    }

    const finalUser = { id: user.id, firstName: user.firstName, lastName: user.lastName, username: user.username };
    return c.json(finalUser);
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch user data" }, 500);
  }
});

export default usersRouter;
