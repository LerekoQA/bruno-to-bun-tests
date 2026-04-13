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
import { getAlertImageUrl, getAlertVideoUrl } from "../s3";
import { getVideoByTrackId } from "../elastic/video";
import { getUserById } from "../db/queries/user";
import { fetchEvents, resolveEventImageUrl } from "../util/events";
import { ForbiddenError, NotFoundError } from "../util/errors";
import { buildInferenceImageUrl } from "../util/inferenceImageToken";
import { emailAnnotatedEvent } from "../util/email";
import { buildAnnotatedImage } from "../util/annotateImage";
import { logger as baseLogger } from "../util/logger";
import { ONE_HOUR_MS } from "../util/time";
import { buildQueryCursor, zQueryArray, zQueryCursor, zQueryId, zQueryNumber, zQueryValidator, zTrackId } from "../util/zodHelpers";
import { shareEventDtoSchema } from "../models/events/share";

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

      const [alertsMap, inferencesMap, video] = await Promise.all([
        crossMatchDocuments(process.env.DA_ALERTS_ALIAS, AlertSchema, [event]),
        crossMatchDocuments(process.env.DA_INFERENCES_ALIAS, InferenceItemSchema, [event]),
        event.alert ? getVideoByTrackId(event.trackId, { gte: event.created }) : undefined,
      ]);

      const alerts = alertsMap.get(event.trackId)?.map(alert => ({
        ...alert,
        mediaUrl: getAlertImageUrl(alert.filePath, alert.vaFilename, alert.s3Bucket),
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

      const videoClipUrl = video ? getAlertVideoUrl(video.filePath, video.s3Bucket, video.videoFilename) : undefined;

      return c.json({ ...event, alerts, inferences, videoClipUrl });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Unknown error" }, 500);
    }
  },
);

eventRouter.post(
  "/:trackId/share",
  zValidator("param", z.object({ trackId: zTrackId })),
  zValidator("json", shareEventDtoSchema),
  checkPermissions([Resource.Event, Permissions.Read]),
  async c => {
    const { trackId } = c.req.valid("param");
    const { annotations, stageWidth, stageHeight, note, recipients, eventLink, ...imageSource } = c.req.valid("json");

    try {
      const event = await getEventById(trackId.trackIdString);

      if (!event) {
        return c.json({ errorMessage: "Event not found" }, 404);
      }

      const orgAccess = await canAccessOrg(event.orgId, c);

      if (!orgAccess) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      const imageUrl = await resolveEventImageUrl(event.trackId, imageSource);
      const annotatedImageBuffer = await buildAnnotatedImage(imageUrl, annotations, stageWidth, stageHeight);
      const user = await getUserById(c.var.user.userId);

      await emailAnnotatedEvent({
        imageBuffer: annotatedImageBuffer,
        note,
        recipients,
        eventLink,
        user: {
          firstName: c.var.user.firstName,
          lastName: c.var.user.lastName,
          email: user?.email,
        },
        event: {
          siteName: event.siteName,
          sensorHumanName: event.sensorHumanName,
          sensorIdStr: event.sensorIdStr,
        },
      });

      return c.json({ success: true }, 200);
    } catch (err) {
      if (err instanceof NotFoundError) {
        return c.json({ errorMessage: err.message }, 404);
      }

      if (err instanceof ForbiddenError) {
        return c.json({ errorMessage: err.message }, 403);
      }

      logger.error(err);
      return c.json({ errorMessage: "Failed to share event" }, 500);
    }
  },
);

export default eventRouter;
