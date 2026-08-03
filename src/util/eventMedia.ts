import type { EventMedia, EventMediaImage } from "../models/events/media";
import { EventImageSourceType } from "../models/events/share";
import { getAlertImageUrl, getSecondaryAlertImageUrl } from "../s3";
import { buildAlertThumbnailUrlAt } from "./alertThumbnailToken";
import { apiPrefix } from "./config";
import { buildInferenceImageUrlFromToken, signInferenceImageToken } from "./inferenceImageToken";
import { normalizeDetections } from "./timescaleDetections";

// Server-side default display size for the events-list media strip; the full-size `url` is untouched
// for the enlarged viewer.
const THUMBNAIL_WIDTH = 256;

export type AlertMediaRow = {
  eventId: string;
  id: string;
  filePath: string | null;
  vaFilename: string | null;
  s3Bucket: string | null;
  s3BucketSecondary: string | null;
  alertImageWidth: number | null;
  alertImageHeight: number | null;
};

export type InferenceMediaRow = {
  eventId: string;
  id: string;
  vfFilename: string | null;
  vfImageWidth: number | null;
  vfImageHeight: number | null;
  s3Url: string | null;
  s3Bucket: string | null;
  filePath: string | null;
  startByte: number | null;
  endByte: number | null;
  objectDetections: unknown;
};

// Renderable rows: the nullable columns an image URL is built from, proven non-null.
type RenderableAlertRow = AlertMediaRow & { filePath: string; vaFilename: string; s3Bucket: string };
type RenderableInferenceRow = InferenceMediaRow & {
  vfFilename: string;
  s3Bucket: string;
  s3Url: string;
  filePath: string;
  startByte: number;
  endByte: number;
};

export type EventMediaSelection = {
  alerts: RenderableAlertRow[];
  inferences: RenderableInferenceRow[];
  totalImages: number;
};

const alertRenderable = (a: AlertMediaRow): a is RenderableAlertRow => a.filePath != null && a.vaFilename != null && a.s3Bucket != null;
const inferenceRenderable = (i: InferenceMediaRow): i is RenderableInferenceRow =>
  i.vfFilename != null && i.s3Bucket != null && i.s3Url != null && i.filePath != null && i.startByte != null && i.endByte != null;

// Pick up to `limit` images for one event's card: alert images first (chronological — UUIDv7 ids
// sort by time), then inference frames. totalImages counts every renderable image so the client
// can show "+N more".
export function selectEventMedia(alerts: AlertMediaRow[], inferences: InferenceMediaRow[], limit: number): EventMediaSelection {
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const renderableAlerts = alerts.filter(alertRenderable).sort(byId);
  const renderableInferences = inferences.filter(inferenceRenderable).sort(byId);

  const cap = Math.max(limit, 0);
  const pickedAlerts = renderableAlerts.slice(0, cap);
  const pickedInferences = renderableInferences.slice(0, Math.max(cap - pickedAlerts.length, 0));

  return {
    alerts: pickedAlerts,
    inferences: pickedInferences,
    totalImages: renderableAlerts.length + renderableInferences.length,
  };
}

export async function buildEventMedia(selection: EventMediaSelection, trackId: string, origin: string): Promise<EventMedia> {
  const alertImages: EventMediaImage[] = await Promise.all(
    selection.alerts.map(async a => {
      const thumbnailUrl = await buildAlertThumbnailUrlAt(`${apiPrefix}/media/alert-thumbnail`, a.filePath, a.vaFilename, a.s3Bucket);
      return {
        type: EventImageSourceType.Alert,
        url: getAlertImageUrl(a.filePath, a.vaFilename, a.s3Bucket),
        urlSecondary: a.s3BucketSecondary
          ? (getSecondaryAlertImageUrl(a.filePath, a.vaFilename, a.s3BucketSecondary) ?? undefined)
          : undefined,
        // Absolute URL built from the request origin: the alert-thumbnail route lives on this
        // same server, so this is the correct base in every environment, and the GUI can use it verbatim.
        thumbnailUrl: `${origin}${thumbnailUrl}&width=${THUMBNAIL_WIDTH}`,
        width: a.alertImageWidth ?? undefined,
        height: a.alertImageHeight ?? undefined,
      };
    }),
  );

  const inferenceImages: EventMediaImage[] = await Promise.all(
    selection.inferences.map(async i => {
      const detections = normalizeDetections(i.objectDetections);
      // Sign once per inference image for the V1 full-size URL.
      const token = await signInferenceImageToken(trackId, i.vfFilename, i.startByte, i.endByte, i.s3Bucket, i.s3Url, i.filePath);
      return {
        type: EventImageSourceType.Inference,
        url: buildInferenceImageUrlFromToken(token),
        width: i.vfImageWidth ?? undefined,
        height: i.vfImageHeight ?? undefined,
        objectDetections: detections.length > 0 ? detections : undefined,
      };
    }),
  );

  return { images: [...alertImages, ...inferenceImages], totalImages: selection.totalImages };
}
