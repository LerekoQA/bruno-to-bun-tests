import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getAlertByTrackId, updateAlertImproveAccuracyFlag, updateAlertSuppressFlag } from "../elastic/alert";
import { getEventById, searchEvents } from "../elastic/event";
import { crossMatchDocuments } from "../elastic/queries";
import { canAccessOrg } from "../guards/orgAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { AlertListItemSchema, AlertSchema } from "../models/elastic/alert";
import { InferenceItemSchema } from "../models/elastic/inference";
import { Permissions, Resource } from "../models/user/permissions";
import { alertsS3Client } from "../s3";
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

eventRouter.patch(
  "/:trackId/flag",
  zValidator("param", z.object({ trackId: zTrackId })),
  zValidator("json", z.discriminatedUnion("flagged", [
    z.object({ flagged: z.literal(true), comment: z.string().optional().default("") }),
    z.object({ flagged: z.literal(false) }),
  ])),
  checkPermissions([Resource.Event, Permissions.Update]),
  async c => {
    const { trackId } = c.req.valid("param");
    const body = c.req.valid("json");
    const { userId, firstName, lastName } = c.var.user;

    const alert = await getAlertByTrackId(trackId.trackIdString);
    if (!alert) {
      return c.json({ errorMessage: "Alert not found" }, 404);
    }

    const orgAccess = await canAccessOrg(alert.orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      const comment = body.flagged ? body.comment : undefined;
      await updateAlertImproveAccuracyFlag(alert.id, alert.index, body.flagged, userId, `${firstName} ${lastName}`, comment);
      return c.json({ success: true });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to update flag" }, 500);
    }
  },
);

eventRouter.patch(
  "/:trackId/silence",
  zValidator("param", z.object({ trackId: zTrackId })),
  zValidator("json", z.object({ silenced: z.boolean(), comment: z.string().optional() })),
  checkPermissions([Resource.Event, Permissions.Update]),
  async c => {
    const { trackId } = c.req.valid("param");
    const { silenced, comment } = c.req.valid("json");

    const alert = await getAlertByTrackId(trackId.trackIdString);
    if (!alert) {
      return c.json({ errorMessage: "Alert not found" }, 404);
    }

    const orgAccess = await canAccessOrg(alert.orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    try {
      await updateAlertSuppressFlag(alert.id, alert.index, silenced, comment);
      return c.json({ success: true });
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Failed to update silence" }, 500);
    }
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
