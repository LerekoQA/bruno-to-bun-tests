import { z } from "zod";

import { getSensorNamesByIds } from "../db/queries/sensors";
import { getSiteNamesByIds } from "../db/queries/sites";
import {
  getAlertByIdTs,
  getAlertsForEvent,
  getEventByIdTs,
  getInferenceByIdTs,
  getInferencesForEvent,
  getLatestImproveFlagsByIds,
  getLatestReviewByAlertIds,
  getVideoForEvent,
} from "../db/queries/timescale/eventDetail";
import type { AlertRow } from "../db/schemas/timescale/alert";
import type { EventRow } from "../db/schemas/timescale/event";
import type { EventFlagRow } from "../db/schemas/timescale/eventFlags";
import { FlaggableType } from "../db/schemas/timescale/eventFlags";
import type { EventReviewRow } from "../db/schemas/timescale/eventReview";
import type { InferenceRow } from "../db/schemas/timescale/inference";
import { ReviewLogEntrySchema } from "../models/elastic/alert";
import { ReviewStatus } from "../models/elastic/event";
import { type EventImageSource, EventImageSourceType } from "../models/events/share";
import { getAlertImageUrl, getAlertVideoUrl } from "../s3";
import { ForbiddenError, NotFoundError } from "./errors";
import { buildInferenceImageUrl } from "./inferenceImageToken";
import { normalizeDetections } from "./timescaleDetections";
import { uuidv7ToMs } from "./uuidv7";

export type EventDetailNames = { sensorIdStr: string; sensorHumanName: string; siteName: string };

const ReviewLogsSchema = z.array(ReviewLogEntrySchema).catch([]);

// Improve-accuracy flag fields shared by alert and inference details; populated only when flagged.
function improveAccuracyFields(flag?: EventFlagRow) {
  return {
    improveAccuracyFlag: flag ? true : undefined,
    improveAccuracyUsername: flag?.flaggedByUsername ?? undefined,
    improveAccuracyTimestamp: flag?.flaggedAt?.getTime(),
    reasonForFlag: flag?.flagReason ?? undefined,
  };
}

// Event core fields, shaped for the frontend DeepAlertEventExtendedSchema (alerts/inferences/
// videoClipUrl are attached by the assembly). Null native dims default to 0 (FE requires numbers).
export function mapEventRowToDetail(row: EventRow, names: EventDetailNames) {
  return {
    id: row.id,
    trackId: row.trackId,
    alert: row.alert,
    created: uuidv7ToMs(row.id),
    sensorEvent: row.sensorEvent.getTime(),
    sensorId: row.sensorId,
    sensorIdStr: names.sensorIdStr,
    sensorHumanName: names.sensorHumanName,
    siteId: row.siteId,
    siteName: names.siteName,
    orgId: row.orgId,
    nativeDepth: row.nativeDepth ?? 0,
    nativeHeight: row.nativeHeight ?? 0,
    nativeWidth: row.nativeWidth ?? 0,
    alertConfigTypesAlerted: row.alertConfigTypesAlerted ?? [],
  };
}

export function mapAlertRowToDetail(
  row: AlertRow,
  ctx: { event: EventRow; names: EventDetailNames; review?: EventReviewRow; flag?: EventFlagRow },
) {
  const { event, names, review, flag } = ctx;
  return {
    id: row.id,
    trackId: event.trackId,
    created: uuidv7ToMs(row.id),
    lastUpdated: row.lastUpdated?.getTime(),
    sensorEvent: event.sensorEvent.getTime(),
    alertType: row.alertType ?? "",
    alertConfigId: row.alertConfigId ?? undefined,
    alertConfigType: row.alertConfigType ?? undefined,
    alertGui: row.alertGui ?? false,
    alertImageHeight: row.alertImageHeight ?? 0,
    alertImageWidth: row.alertImageWidth ?? 0,
    classLabel: row.classLabel ?? "",
    message: row.message ?? "",
    shortMessage: row.shortMessage ?? "",
    probability: row.probability ?? 0,
    priority: row.priority ?? undefined,
    priorityReason: row.priorityReason ?? undefined,
    recommendedAction: row.recommendedAction ?? undefined,
    observations: row.observations ?? undefined,
    suppressFlag: row.suppressFlag ?? undefined,
    timezoneStr: row.timezoneStr ?? "",
    triggeredRuleEvals: row.triggeredRuleEvals ?? [],
    vaFilename: row.vaFilename ?? "",
    vfFilename: row.vfFilename ?? "",
    s3Url: row.s3Url ?? "",
    s3Bucket: row.s3Bucket ?? "",
    s3UrlSecondary: row.s3UrlSecondary ?? "",
    s3BucketSecondary: row.s3BucketSecondary ?? "",
    filePath: row.filePath ?? "",
    orgId: row.orgId,
    sensorId: row.sensorId,
    sensorIdStr: names.sensorIdStr,
    sensorHumanName: names.sensorHumanName,
    siteId: row.siteId,
    siteName: names.siteName,
    reviewStatus: review?.reviewStatus ?? ReviewStatus.Unreviewed,
    reviewLogs: ReviewLogsSchema.parse(review?.reviewLogs ?? []),
    ...improveAccuracyFields(flag),
  };
}

export function mapInferenceRowToDetail(row: InferenceRow, ctx: { trackId: string; flag?: EventFlagRow }) {
  const { trackId, flag } = ctx;
  return {
    id: row.id,
    trackId,
    created: uuidv7ToMs(row.id),
    classifier: row.classifier ?? "",
    recordType: row.recordType ?? "",
    vfImageWidth: row.vfImageWidth ?? 0,
    vfImageHeight: row.vfImageHeight ?? 0,
    vfFilename: row.vfFilename ?? "",
    s3Url: row.s3Url ?? "",
    s3Bucket: row.s3Bucket ?? "",
    filePath: row.filePath ?? "",
    startByte: row.startByte ?? 0,
    endByte: row.endByte ?? 0,
    objectDetections: normalizeDetections(row.objectDetections),
    ...improveAccuracyFields(flag),
  };
}

export type EventDetailCore = { event: EventRow; alertRows: AlertRow[]; inferenceRows: InferenceRow[] };

// First (cheap) phase: the event row plus its alert/inference rows. All three key off the same
// UUID, so they fetch together. Returns null when the event doesn't exist. The caller authorizes
// on `core.event.orgId` BEFORE calling buildEventDetailFromTimescale, so the expensive enrichment
// (names, reviews, flags, video, S3 presigning) never runs for a forbidden request.
export async function fetchEventDetailCoreFromTimescale(id: string): Promise<EventDetailCore | null> {
  const [event, alertRows, inferenceRows] = await Promise.all([getEventByIdTs(id), getAlertsForEvent(id), getInferencesForEvent(id)]);
  return event ? { event, alertRows, inferenceRows } : null;
}

// Second phase: enrich the core into the full detail payload (event + full alerts/inferences +
// video clip URL). Run only after the caller has authorized access to the event's org.
export async function buildEventDetailFromTimescale({ event, alertRows, inferenceRows }: EventDetailCore) {
  const alertIds = alertRows.map(a => a.id);
  const inferenceIds = inferenceRows.map(i => i.id);
  const [siteRows, sensorRows, reviews, alertFlags, inferenceFlags, video] = await Promise.all([
    getSiteNamesByIds([event.siteId], true),
    getSensorNamesByIds([event.sensorId], true),
    getLatestReviewByAlertIds(alertIds),
    getLatestImproveFlagsByIds(FlaggableType.Alert, alertIds),
    getLatestImproveFlagsByIds(FlaggableType.Inference, inferenceIds),
    event.alert ? getVideoForEvent(event.id) : undefined,
  ]);

  const sensor = sensorRows[0];
  const names: EventDetailNames = {
    sensorIdStr: sensor?.sensorIdStr ?? String(event.sensorId),
    sensorHumanName: sensor?.humanName ?? "",
    siteName: siteRows[0]?.name ?? "",
  };

  const alerts = alertRows.map(row => {
    const mapped = mapAlertRowToDetail(row, { event, names, review: reviews.get(row.id), flag: alertFlags.get(row.id) });
    // Only presign when the storage fields exist; null columns would otherwise presign an empty path.
    const mediaUrl =
      mapped.filePath && mapped.vaFilename && mapped.s3Bucket ? getAlertImageUrl(mapped.filePath, mapped.vaFilename, mapped.s3Bucket) : "";
    return { ...mapped, mediaUrl };
  });

  const inferences = await Promise.all(
    inferenceRows.map(async row => {
      const mapped = mapInferenceRowToDetail(row, { trackId: event.trackId, flag: inferenceFlags.get(row.id) });
      const mediaUrl =
        mapped.vfFilename && mapped.s3Bucket && mapped.filePath
          ? await buildInferenceImageUrl(
              mapped.trackId,
              mapped.vfFilename,
              mapped.startByte,
              mapped.endByte,
              mapped.s3Bucket,
              mapped.s3Url,
              mapped.filePath,
            )
          : "";
      return { ...mapped, mediaUrl };
    }),
  );

  // `filename` is nullable on older rows; without it (or path/bucket) there's no clip URL to presign.
  const videoClipUrl =
    video?.filename && video.filePath && video.s3Bucket ? getAlertVideoUrl(video.filePath, video.s3Bucket, video.filename) : undefined;

  return { ...mapEventRowToDetail(event, names), alerts, inferences, videoClipUrl };
}

// Minimal event projection for the share email (orgId/trackId + display names).
export async function resolveSharedEventFromTimescale(id: string) {
  const event = await getEventByIdTs(id);
  if (!event) {
    return undefined;
  }
  const [siteRows, sensorRows] = await Promise.all([getSiteNamesByIds([event.siteId], true), getSensorNamesByIds([event.sensorId], true)]);
  const sensor = sensorRows[0];
  return {
    orgId: event.orgId,
    trackId: event.trackId,
    siteName: siteRows[0]?.name ?? "",
    sensorHumanName: sensor?.humanName ?? "",
    sensorIdStr: sensor?.sensorIdStr ?? String(event.sensorId),
  };
}

// Share-image URL resolved entirely from Timescale (no Elasticsearch dependency): look the chosen
// alert/inference up by its UUIDv7 id and confirm it belongs to the event before presigning.
// Mirrors resolveEventImageUrl's error semantics (NotFound/Forbidden → 404/403 in the handler).
export async function resolveSharedImageUrlFromTimescale(
  eventId: string,
  eventTrackId: string,
  imageSource: EventImageSource,
): Promise<string> {
  if (imageSource.imageSource === EventImageSourceType.Inference) {
    const inference = await getInferenceByIdTs(imageSource.inferenceId);
    if (!inference) {
      throw new NotFoundError("Inference not found");
    }
    if (inference.eventId !== eventId) {
      throw new ForbiddenError("Inference does not belong to this event");
    }
    return buildInferenceImageUrl(
      eventTrackId,
      inference.vfFilename ?? "",
      inference.startByte ?? 0,
      inference.endByte ?? 0,
      inference.s3Bucket ?? "",
      inference.s3Url ?? "",
      inference.filePath ?? "",
    );
  }

  const alert = await getAlertByIdTs(imageSource.alertId);
  if (!alert) {
    throw new NotFoundError("Alert not found");
  }
  if (alert.eventId !== eventId) {
    throw new ForbiddenError("Alert does not belong to this event");
  }
  return getAlertImageUrl(alert.filePath ?? "", alert.vaFilename ?? "", alert.s3Bucket ?? "");
}
