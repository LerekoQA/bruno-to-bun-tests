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
import { type EventImageSource, EventImageSourceType, type ResolvedImageUrl } from "../models/events/share";
import { getAlertImageUrl, getAlertVideoUrl, getSecondaryAlertImageUrl } from "../s3";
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

// Assemble the full detail payload (event + full alerts/inferences + video clip URL) from an
// already-fetched event row. Callers fetch the event, authorize against it, and only then call
// this — so none of the child queries or enrichment runs for a missing or forbidden event.
export async function buildEventDetailFromTimescale(event: EventRow) {
  const [alertRows, inferenceRows, siteRows, sensorRows, video] = await Promise.all([
    getAlertsForEvent(event.id, event),
    getInferencesForEvent(event.id, event),
    getSiteNamesByIds([event.siteId], true),
    getSensorNamesByIds([event.sensorId], true),
    event.alert ? getVideoForEvent(event.id, event) : undefined,
  ]);

  // Second wave: keyed off the alert/inference ids from the first.
  const [reviews, alertFlags, inferenceFlags] = await Promise.all([
    getLatestReviewByAlertIds(alertRows.map(a => a.id)),
    getLatestImproveFlagsByIds(
      FlaggableType.Alert,
      alertRows.map(a => a.id),
    ),
    getLatestImproveFlagsByIds(
      FlaggableType.Inference,
      inferenceRows.map(i => i.id),
    ),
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
    const mediaUrlSecondary =
      mapped.filePath && mapped.vaFilename && mapped.s3BucketSecondary
        ? getSecondaryAlertImageUrl(mapped.filePath, mapped.vaFilename, mapped.s3BucketSecondary)
        : null;
    return { ...mapped, mediaUrl, mediaUrlSecondary };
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
): Promise<ResolvedImageUrl> {
  if (imageSource.imageSource === EventImageSourceType.Inference) {
    const inference = await getInferenceByIdTs(imageSource.inferenceId);
    if (!inference) {
      throw new NotFoundError("Inference not found");
    }
    if (inference.eventId !== eventId) {
      throw new ForbiddenError("Inference does not belong to this event");
    }
    const url = await buildInferenceImageUrl(
      eventTrackId,
      inference.vfFilename ?? "",
      inference.startByte ?? 0,
      inference.endByte ?? 0,
      inference.s3Bucket ?? "",
      inference.s3Url ?? "",
      inference.filePath ?? "",
    );
    return { url };
  }

  const alert = await getAlertByIdTs(imageSource.alertId);
  if (!alert) {
    throw new NotFoundError("Alert not found");
  }
  if (alert.eventId !== eventId) {
    throw new ForbiddenError("Alert does not belong to this event");
  }
  return {
    url: getAlertImageUrl(alert.filePath ?? "", alert.vaFilename ?? "", alert.s3Bucket ?? ""),
    urlSecondary: alert.s3BucketSecondary
      ? (getSecondaryAlertImageUrl(alert.filePath ?? "", alert.vaFilename ?? "", alert.s3BucketSecondary) ?? undefined)
      : undefined,
  };
}
