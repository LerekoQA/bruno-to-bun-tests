import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { orgHasFeature } from "../db/queries/feature";
import { getEventByIdTs } from "../db/queries/timescale/eventDetail";
import { getUserById } from "../db/queries/user";
import { getEventById } from "../elastic/event";
import { crossMatchDocuments } from "../elastic/queries";
import { getVideoByTrackId } from "../elastic/video";
import { canAccessOrg } from "../guards/orgAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { TimescaleCursorSchema } from "../models/common/modelId";
import { AlertListItemSchema, AlertSchema, AlertTypeEnum } from "../models/elastic/alert";
import { EventCursorSchema, EventTypeEnum } from "../models/elastic/event";
import { InferenceItemSchema } from "../models/elastic/inference";
import { shareEventDtoSchema } from "../models/events/share";
import { DataSource, FeatureFlag } from "../models/feature";
import { Permissions, Resource } from "../models/user/permissions";
import { getAlertImageUrl, getAlertVideoUrl, getSecondaryAlertImageUrl } from "../s3";
import { buildAnnotatedImage, withImageFallback } from "../util/annotateImage";
import { emailAnnotatedEvent } from "../util/email";
import { ForbiddenError, NotFoundError } from "../util/errors";
import { fetchEvents, resolveEventImageUrl } from "../util/events";
import { buildInferenceImageUrl } from "../util/inferenceImageToken";
import { logger as baseLogger } from "../util/logger";
import { requestOrigin } from "../util/requestOrigin";
import { ONE_HOUR_MS } from "../util/time";
import {
  buildEventDetailFromTimescale,
  resolveSharedEventFromTimescale,
  resolveSharedImageUrlFromTimescale,
} from "../util/timescaleEventDetail";
import { fetchEventsFromTimescale } from "../util/timescaleEvents";
import {
  buildQueryCursor,
  zEventIdParam,
  zQueryArray,
  zQueryBool,
  zQueryCursor,
  zQueryId,
  zQueryNumber,
  zQueryValidator,
} from "../util/zodHelpers";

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
      // Opaque cursor string decoded per data source (ES vs Timescale) in the handler.
      cursor: z.string().optional(),
      // Override the TimescaleQueries feature flag for this request (testing/cutover): true forces
      // Timescale, false forces Elasticsearch. When omitted, the org feature flag decides.
      useTimescale: zQueryBool.optional(),
      // Opt-in media expansion for the activity-images dialog (Timescale path only).
      includeMedia: zQueryBool.default(false),
      mediaLimit: zQueryNumber.pipe(z.number().int().min(0).max(20)).default(4),
    }),
  ),
  checkPermissions([Resource.Event, Permissions.Read]),
  async c => {
    const {
      orgId,
      limit,
      cursor,
      eventType,
      alertType,
      useTimescale: forceTimescale,
      includeMedia,
      mediaLimit,
      ...filters
    } = c.req.valid("query");

    const orgAccess = await canAccessOrg(orgId, c);

    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    // The `useTimescale` query param overrides the feature flag (`false` forces ES, so `??` not `||`).
    const useTimescale = forceTimescale ?? (await orgHasFeature(orgId, FeatureFlag.TimescaleQueries));

    if (useTimescale) {
      const tsCursor = zQueryCursor(TimescaleCursorSchema).parse(cursor);

      const fetchStart = performance.now();
      const { events, totalEvents, totalEventsCapped, nextCursor } = await fetchEventsFromTimescale(orgId, {
        filters,
        eventType,
        alertType,
        cursorId: tsCursor?.id,
        limit,
        includeMedia,
        mediaLimit,
        origin: requestOrigin(c),
      });
      logger.debug(`Found ${events.length} timescale events in ${Math.round(performance.now() - fetchStart)}ms`);

      return c.json({
        dataSource: DataSource.Timescale,
        totalEvents,
        totalEventsCapped,
        cursor: nextCursor ? buildQueryCursor(nextCursor) : undefined,
        events,
      });
    }

    const esCursor = zQueryCursor(EventCursorSchema).parse(cursor);

    const fetchStart = performance.now();
    const { events, totalEvents, nextCursor } = await fetchEvents(orgId, {
      eventType,
      alertType,
      filters,
      pagination: { cursor: esCursor, limit },
    });
    logger.debug(`Found ${events.length} events [eventType=${eventType ?? "all"}] in ${Math.round(performance.now() - fetchStart)}ms`);

    // Populate alerts for all event types (Elasticsearch path)
    const alerts = await crossMatchDocuments(
      process.env.DA_ALERTS_ALIAS,
      AlertListItemSchema,
      events.filter(ev => ev.alert),
    );

    for (const event of events) {
      event.alerts = alerts.get(event.trackId);
    }

    return c.json({
      dataSource: DataSource.Elasticsearch,
      totalEvents,
      totalEventsCapped: false,
      cursor: nextCursor ? buildQueryCursor(nextCursor) : undefined,
      events,
    });
  },
);

eventRouter.get(
  "/:id",
  zValidator("param", z.object({ id: zEventIdParam })),
  checkPermissions([Resource.Event, Permissions.Read]),
  async c => {
    const { id } = c.req.valid("param");

    try {
      if (id.isUuid) {
        const event = await getEventByIdTs(id.value);
        if (!event) {
          return c.json({ errorMessage: "Event not found" }, 404);
        }
        // Authorize before the child queries and enrichment (alerts/inferences/names/reviews/
        // flags/video + presigning).
        if (!(await canAccessOrg(event.orgId, c))) {
          return c.json({ errorMessage: "Forbidden" }, 403);
        }
        return c.json(await buildEventDetailFromTimescale(event));
      }

      const event = await getEventById(id.value);
      if (!event) {
        return c.json({ errorMessage: "Event not found" }, 404);
      }
      if (!(await canAccessOrg(event.orgId, c))) {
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
        mediaUrlSecondary: alert.s3BucketSecondary
          ? getSecondaryAlertImageUrl(alert.filePath, alert.vaFilename, alert.s3BucketSecondary)
          : null,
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
  "/:id/share",
  zValidator("param", z.object({ id: zEventIdParam })),
  zValidator("json", shareEventDtoSchema),
  checkPermissions([Resource.Event, Permissions.Read]),
  async c => {
    const { id } = c.req.valid("param");
    const { annotations, stageWidth, stageHeight, note, recipients, eventLink, ...imageSource } = c.req.valid("json");

    try {
      const event = id.isUuid ? await resolveSharedEventFromTimescale(id.value) : await getEventById(id.value);

      if (!event) {
        return c.json({ errorMessage: "Event not found" }, 404);
      }

      if (!(await canAccessOrg(event.orgId, c))) {
        return c.json({ errorMessage: "Forbidden" }, 403);
      }

      // Resolve the chosen image from the same store as the event: Timescale for UUIDv7 ids
      // (no ES dependency), Elasticsearch for legacy trackIds.
      const image = id.isUuid
        ? await resolveSharedImageUrlFromTimescale(id.value, event.trackId, imageSource)
        : await resolveEventImageUrl(event.trackId, imageSource);
      const annotatedImageBuffer = await withImageFallback(image.url, image.urlSecondary, url =>
        buildAnnotatedImage(url, annotations, stageWidth, stageHeight),
      );
      const user = await getUserById(c.var.user.userId);

      await emailAnnotatedEvent({
        imageBuffer: annotatedImageBuffer,
        note,
        recipients,
        eventLink,
        user: { firstName: c.var.user.firstName, lastName: c.var.user.lastName, email: user?.email },
        event: { siteName: event.siteName, sensorHumanName: event.sensorHumanName, sensorIdStr: event.sensorIdStr },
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
