import { Hono } from "hono";
import { z } from "zod";

import { searchEvents } from "../elastic/event";
import { crossMatchDocuments } from "../elastic/queries";
import { canAccessOrg } from "../guards/orgAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { AlertListItemSchema } from "../models/elastic/alert";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";
import { ONE_HOUR_MS } from "../util/time";
import { buildQueryCursor, zQueryArray, zQueryCursor, zQueryId, zQueryNumber, zQueryValidator } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "EVENT-ROUTER" });
const eventRouter = new Hono<{ Variables: ValidatedVariables }>();

eventRouter.get(
  "/",
  zQueryValidator(
    z.object({
      orgId: zQueryId,
      siteIds: zQueryArray(zQueryId).optional(),
      sensorIds: zQueryArray(zQueryId).optional(),
      alertConfigTypes: zQueryArray(z.string()).optional(),
      startTime: zQueryNumber.default(() => Date.now() - ONE_HOUR_MS),
      endTime: zQueryNumber.default(() => Date.now()),
      limit: zQueryNumber.default(100),
      cursor: zQueryCursor(z.object({ created: z.number(), trackId: z.string() })),
    }),
  ),
  checkPermissions([Resource.Event, Permissions.Read]),
  async c => {
    const { orgId, limit, cursor, ...filters } = c.req.valid("query");

    const orgAccess = await canAccessOrg(orgId, c);

    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const { events, totalEvents, timeTakenMs, nextCursor } = await searchEvents(orgId, { ...filters }, { cursor, limit });

    logger.debug(`Found ${events.length} events in ${timeTakenMs}ms`);

    // Only search for alerts in events that have an alert flag set
    const alerts = await crossMatchDocuments(
      process.env.DA_ALERTS_ALIAS,
      AlertListItemSchema,
      events.filter(ev => ev.alert),
    );

    for (const event of events) {
      event.alerts = alerts.get(event.trackId);
    }

    return c.json({ totalEvents, cursor: nextCursor ? buildQueryCursor(nextCursor) : undefined, events });
  },
);

export default eventRouter;
