import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getAlertById, updateAlertImproveAccuracyFlag, updateAlertSuppressFlag } from "../elastic/alert";
import { canAccessOrg } from "../guards/orgAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "ALERTS-ROUTER" });
const alertsRouter = new Hono<{ Variables: ValidatedVariables }>();

alertsRouter.patch(
  "/:alertId/flag",
  zValidator("param", z.object({ alertId: z.string() })),
  zValidator(
    "json",
    z.discriminatedUnion("flagged", [
      z.object({ flagged: z.literal(true), comment: z.string().optional().default("") }),
      z.object({ flagged: z.literal(false) }),
    ]),
  ),
  // @todo consider adding `Alert` resource?
  checkPermissions([Resource.Event, Permissions.Update]),
  async c => {
    const { alertId } = c.req.valid("param");
    const body = c.req.valid("json");
    const { userId, firstName, lastName } = c.var.user;

    const alert = await getAlertById(alertId);
    if (!alert) {
      return c.json({ errorMessage: "Alert not found" }, 404);
    }

    const orgAccess = await canAccessOrg(alert.orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      const comment = body.flagged ? body.comment : undefined;
      await updateAlertImproveAccuracyFlag(alertId, alert.index, body.flagged, userId, `${firstName} ${lastName}`, comment);
      return c.json({}, { status: 200 });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to update flag" }, 500);
    }
  },
);

alertsRouter.patch(
  "/:alertId/silence",
  zValidator("param", z.object({ alertId: z.string() })),
  zValidator("json", z.object({ silenced: z.boolean(), comment: z.string().optional() })),
  // @todo consider adding `Alert` resource?
  checkPermissions([Resource.Event, Permissions.Update]),
  async c => {
    const { alertId } = c.req.valid("param");
    const { silenced, comment } = c.req.valid("json");
    const { userId, firstName, lastName } = c.var.user;

    const alert = await getAlertById(alertId);
    if (!alert) {
      return c.json({ errorMessage: "Alert not found" }, 404);
    }

    const orgAccess = await canAccessOrg(alert.orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      await updateAlertSuppressFlag(alertId, alert.index, silenced, userId, `${firstName} ${lastName}`, comment);
      return c.json({}, { status: 200 });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to update silence" }, 500);
    }
  },
);

export default alertsRouter;
