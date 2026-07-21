import { describe, expect, test } from "bun:test";

import { type AlertChangeRow, mergeFeeds } from "../db/queries/timescale/alert";

const row = (id: string, reviewId: string | null = null): AlertChangeRow =>
  ({
    id,
    lastUpdated: null,
    reviewId,
    reviewStatus: reviewId ? "done" : null,
    flagId: null,
    lastUpdatedBy: null,
    suppressFlag: null,
    classLabel: null,
    message: null,
    shortMessage: null,
    alertType: "object",
    priority: null,
    priorityReason: null,
    recommendedAction: null,
    observations: null,
    probability: null,
    sensorId: 7,
    siteId: 3,
    orgId: 2,
    alertImageHeight: null,
    alertImageWidth: null,
    timezoneStr: null,
    auraCalloutTag: null,
    auraCalloutStatus: null,
    filePath: null,
    vaFilename: null,
    s3Bucket: null,
  }) as AlertChangeRow;

describe("mergeFeeds", () => {
  test("dedups the same alert across feeds", () => {
    expect(mergeFeeds([row("a")], [row("a")], [row("a")])).toHaveLength(1);
  });
  test("keeps the row carrying the freshest review id", () => {
    // activityKey compares the ms embedded in the UUIDv7 prefix, so the later-timestamped id (ms=9) wins.
    const merged = mergeFeeds([row("a", "00000000-0001-7000-8000-000000000000")], [row("a", "00000000-0009-7000-8000-000000000000")]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.reviewId).toBe("00000000-0009-7000-8000-000000000000");
  });
  test("a reviewed row replaces an unreviewed one for the same alert", () => {
    const merged = mergeFeeds([row("a", null)], [row("a", "00000000-0005-7000-8000-000000000000")]);
    expect(merged[0]?.reviewId).toBe("00000000-0005-7000-8000-000000000000");
  });
  test("a flagged row (no review) outranks a bare created row for the same alert", () => {
    // The created feed carries no flag ids; a same-window flag-only change must still win.
    const flagged: AlertChangeRow = { ...row("a"), flagId: "00000000-00f1-7000-8000-000000000000" };
    const merged = mergeFeeds([row("a")], [], [flagged]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.flagId).toBe("00000000-00f1-7000-8000-000000000000");
  });
  test("on an activityKey tie the review-carrying row wins regardless of feed order", () => {
    // Ghost-alert regression: a post-review last_updated bump gives the bare row and the reviewed row
    // the same activityKey; the reviewed row must win even from a later source position.
    const bare: AlertChangeRow = { ...row("a"), lastUpdated: new Date(9) };
    const reviewed: AlertChangeRow = { ...row("a", "00000000-0005-7000-8000-000000000000"), lastUpdated: new Date(9) };
    expect(mergeFeeds([bare], [reviewed])[0]?.reviewId).toBe("00000000-0005-7000-8000-000000000000");
    expect(mergeFeeds([reviewed], [bare])[0]?.reviewId).toBe("00000000-0005-7000-8000-000000000000");
  });
  test("keeps distinct alerts", () => {
    expect(mergeFeeds([row("a"), row("b")], [row("c")])).toHaveLength(3);
  });

  test("an updated row (current status via lateral, new lastUpdated) outranks a bare created row", () => {
    // The updated feed surfaces a column change (e.g. aura status) carrying the alert's current review
    // status and the bumped lastUpdated; it must win over the same alert's bare created-feed row.
    const created = row("a");
    const updated: AlertChangeRow = { ...row("a", "00000000-0000-7000-8000-0000000000a1"), lastUpdated: new Date(5) };
    const merged = mergeFeeds([created], [], [], [updated]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.reviewId).toBe("00000000-0000-7000-8000-0000000000a1");
    expect(merged[0]?.lastUpdated).toEqual(new Date(5));
  });
});
