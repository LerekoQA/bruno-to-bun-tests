import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getInferenceById, updateInferenceImproveAccuracyFlag } from "../elastic/inference";
import { canAccessOrg } from "../guards/orgAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "INFERENCES-ROUTER" });
const inferencesRouter = new Hono<{ Variables: ValidatedVariables }>();

inferencesRouter.patch(
  "/:inferenceId/flag",
  zValidator("param", z.object({ inferenceId: z.string() })),
  zValidator(
    "json",
    z.discriminatedUnion("flagged", [
      z.object({ flagged: z.literal(true), comment: z.string().optional().default("") }),
      z.object({ flagged: z.literal(false) }),
    ]),
  ),
  // @todo consider adding `Inference` resource?
  checkPermissions([Resource.Event, Permissions.Update]),
  async c => {
    const { inferenceId } = c.req.valid("param");
    const body = c.req.valid("json");
    const { userId, firstName, lastName } = c.var.user;

    const inference = await getInferenceById(inferenceId);
    if (!inference) {
      return c.json({ errorMessage: "Inference not found" }, 404);
    }

    const orgAccess = await canAccessOrg(inference.orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      const comment = body.flagged ? body.comment : undefined;
      await updateInferenceImproveAccuracyFlag(inferenceId, inference.index, body.flagged, userId, `${firstName} ${lastName}`, comment);
      return c.json({}, { status: 200 });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to update flag" }, 500);
    }
  },
);

export default inferencesRouter;
