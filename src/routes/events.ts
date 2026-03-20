import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getEventById } from "../elastic/event";
import { crossMatchDocuments } from "../elastic/queries";
import { canAccessOrg } from "../guards/orgAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { AlertTypeEnum, AlertListItemSchema, AlertSchema } from "../models/elastic/alert";
import { InferenceItemSchema } from "../models/elastic/inference";
import { EventCursorSchema, EventTypeEnum } from "../models/elastic/event";
import { Permissions, Resource } from "../models/user/permissions";
import { alertsS3Client } from "../s3";
import { fetchEvents } from "../util/events";
import { buildInferenceImageUrl } from "../util/inferenceImageToken";
import { logger as baseLogger } from "../util/logger";
import { ONE_HOUR_MS, ONE_WEEK } from "../util/time";
import { buildQueryCursor, zQueryArray, zQueryCursor, zQueryId, zQueryNumber, zQueryValidator, zTrackId } from "../util/zodHelpers";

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
      alertType: AlertTypeEnum.optional(),
      eventType: EventTypeEnum.optional(),
      startTime: zQueryNumber.default(() => Date.now() - ONE_HOUR_MS),
      endTime: zQueryNumber.default(() => Date.now()),
      limit: zQueryNumber.default(100),
      cursor: zQueryCursor(EventCursorSchema),
    }),
  ),
  checkPermissions([Resource.Event, Permissions.Read]),
  async c => {
    const { orgId, limit, cursor, eventType, alertType, ...filters } = c.req.valid("query");

    const orgAccess = await canAccessOrg(orgId, c);

    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const fetchStart = performance.now();
    const { events, totalEvents, nextCursor } = await fetchEvents(orgId, {
      eventType,
      alertType,
      filters,
      pagination: { cursor, limit },
    });

    const fetchEnd = performance.now();
    const queryTimeMs = Math.round(fetchEnd - fetchStart);
    logger.debug(`Found ${events.length} events [eventType=${eventType ?? "all"}] in ${queryTimeMs}ms`);

    // Populate alerts for all event types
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

eventRouter.get(
  "/:trackId",
  zValidator("param", z.object({ trackId: zTrackId })),
  checkPermissions([Resource.Event, Permissions.Read]),
  async c => {
    const { trackId } = c.req.valid("param");

    try {
      const event = await getEventById(trackId.trackIdString);
      if (!event) {
        return c.json({ errorMessage: "Event not found" }, 404);
      }

      const orgAccess = await canAccessOrg(event.orgId, c);

      if (!orgAccess) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const alertsMap = await crossMatchDocuments(process.env.DA_ALERTS_ALIAS, AlertSchema, [event]);
      const inferencesMap = await crossMatchDocuments(process.env.DA_INFERENCES_ALIAS, InferenceItemSchema, [event]);

      const alerts = alertsMap.get(event.trackId)?.map(alert => ({
        ...alert,
        mediaUrl: alertsS3Client.presign(`${alert.filePath}/${alert.vaFilename}`, {
          bucket: alert.s3Bucket,
          expiresIn: ONE_WEEK,
        }),
      }));

      const inferences = await Promise.all(
        (inferencesMap.get(event.trackId) ?? []).map(inference =>
          buildInferenceImageUrl(
            inference.trackId,
            inference.vfFilename,
            inference.startByte,
            inference.endByte,
            inference.s3Bucket,
            inference.s3Url,
            inference.filePath,
          ).then(mediaUrl => ({ ...inference, mediaUrl })),
        ),
      );

      return c.json({ ...event, alerts, inferences });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Unknown error" }, 500);
    }
  },
);

export default eventRouter;
