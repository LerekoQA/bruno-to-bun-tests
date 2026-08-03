import { describe, expect, test } from "bun:test";

import { EventImageSourceType } from "../models/events/share";
import { type AlertMediaRow, buildEventMedia, type InferenceMediaRow, selectEventMedia } from "../util/eventMedia";

const alertRow = (id: string, over: Partial<AlertMediaRow> = {}): AlertMediaRow => ({
  eventId: "ev1",
  id,
  filePath: "site/track",
  vaFilename: `${id}.jpg`,
  s3Bucket: "alerts-bucket",
  s3BucketSecondary: null,
  alertImageWidth: 640,
  alertImageHeight: 480,
  ...over,
});

const inferenceRow = (id: string, over: Partial<InferenceMediaRow> = {}): InferenceMediaRow => ({
  eventId: "ev1",
  id,
  vfFilename: `${id}.jpg`,
  vfImageWidth: 640,
  vfImageHeight: 480,
  s3Url: "https://s3",
  s3Bucket: "inf-bucket",
  filePath: "site/track",
  startByte: 0,
  endByte: 100,
  objectDetections: null,
  ...over,
});

describe("selectEventMedia", () => {
  test("alert images take precedence, capped at limit, totals count everything", () => {
    const alerts = [alertRow("a1"), alertRow("a2")];
    const inferences = [inferenceRow("i1"), inferenceRow("i2"), inferenceRow("i3")];
    const sel = selectEventMedia(alerts, inferences, 4);
    expect(sel.alerts.map(a => a.id)).toEqual(["a1", "a2"]);
    expect(sel.inferences.map(i => i.id)).toEqual(["i1", "i2"]);
    expect(sel.totalImages).toBe(5);
  });

  test("more alerts than limit: only alerts, in id order", () => {
    const alerts = [alertRow("a3"), alertRow("a1"), alertRow("a2")];
    const sel = selectEventMedia(alerts, [inferenceRow("i1")], 2);
    expect(sel.alerts.map(a => a.id)).toEqual(["a1", "a2"]);
    expect(sel.inferences).toEqual([]);
    expect(sel.totalImages).toBe(4);
  });

  test("rows missing the fields needed to build a URL are skipped and not counted", () => {
    const alerts = [alertRow("a1", { vaFilename: null })];
    const inferences = [inferenceRow("i1", { vfFilename: null }), inferenceRow("i2")];
    const sel = selectEventMedia(alerts, inferences, 4);
    expect(sel.alerts).toEqual([]);
    expect(sel.inferences.map(i => i.id)).toEqual(["i2"]);
    expect(sel.totalImages).toBe(1);
  });

  test("empty inputs yield an empty selection", () => {
    const sel = selectEventMedia([], [], 4);
    expect(sel).toEqual({ alerts: [], inferences: [], totalImages: 0 });
  });

  test("negative limit returns empty alerts/inferences but correct totalImages", () => {
    const alerts = [alertRow("a1"), alertRow("a2")];
    const inferences = [inferenceRow("i1"), inferenceRow("i2")];
    const sel = selectEventMedia(alerts, inferences, -1);
    expect(sel.alerts).toEqual([]);
    expect(sel.inferences).toEqual([]);
    expect(sel.totalImages).toBe(4);
  });
});

describe("buildEventMedia", () => {
  test("produces alert URLs before inference URLs with dimensions and total", async () => {
    const selection = selectEventMedia([alertRow("a1")], [inferenceRow("i1")], 4);
    const media = await buildEventMedia(selection, "cam1_20260724_1200_track_0", "http://localhost:3000");
    expect(media.totalImages).toBe(2);
    expect(media.images).toHaveLength(2);
    expect(media.images[0]).toMatchObject({ type: "alert", width: 640, height: 480 });
    expect(media.images[0]?.url).toContain("a1.jpg");
    expect(media.images[0]?.urlSecondary).toBeUndefined();
    expect(media.images[1]?.type).toBe(EventImageSourceType.Inference);
    expect(media.images[1]?.url).toContain("/api/v1/inference_image?token=");
    // Inference thumbnails are deferred: re-adding emission requires re-adding the route + auth exemption.
    expect(media.images[1]).not.toHaveProperty("thumbnailUrl");
  });

  test("empty selection produces empty media", async () => {
    const media = await buildEventMedia(selectEventMedia([], [], 4), "t", "http://localhost:3000");
    expect(media).toEqual({ images: [], totalImages: 0 });
  });

  test("normalizes tuple-form objectDetections to object shape on inference images", async () => {
    const rawDetections = [["vehicles", 0.29, 1, 2, 3, 4]]; // array of tuples: [class, probability, x0, y0, x1, y1]
    const selection = selectEventMedia([], [inferenceRow("i1", { objectDetections: rawDetections })], 4);
    const media = await buildEventMedia(selection, "cam1_20260724_1200_track_0", "http://localhost:3000");
    expect(media.images[0]?.objectDetections).toEqual([
      { inferenceClass: "vehicles", inferenceProbability: 0.29, x0: 1, y0: 2, x1: 3, y1: 4 },
    ]);
  });

  test("alert images never get an objectDetections field", async () => {
    const selection = selectEventMedia([alertRow("a1")], [], 4);
    const media = await buildEventMedia(selection, "cam1_20260724_1200_track_0", "http://localhost:3000");
    expect(media.images[0]).not.toHaveProperty("objectDetections");
  });

  test("inference images with null objectDetections omit the field", async () => {
    const selection = selectEventMedia([], [inferenceRow("i1")], 4);
    const media = await buildEventMedia(selection, "cam1_20260724_1200_track_0", "http://localhost:3000");
    expect(media.images[0]?.objectDetections).toBeUndefined();
  });

  test("alert image thumbnailUrl is an absolute /media/alert-thumbnail URL with a default width", async () => {
    const selection = selectEventMedia([alertRow("a1")], [], 4);
    const media = await buildEventMedia(selection, "cam1_20260724_1200_track_0", "http://localhost:3000");
    const thumbnailUrl = media.images[0]?.thumbnailUrl;
    expect(thumbnailUrl).toStartWith("http://localhost:3000/api/v2.0/media/alert-thumbnail?token=");
    expect(thumbnailUrl).toContain("&width=256");
  });
});
