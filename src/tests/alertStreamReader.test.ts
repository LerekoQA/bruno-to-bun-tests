import { describe, expect, test } from "bun:test";
import type { StreamAlertRow } from "../models/realtime/alert.model";
import type { VmsAlert } from "../models/vms/alert.model";
import { deliverBatch, deliverIsolating } from "../realtime/alertStream/reader";

const streamRow = (siteId: number): StreamAlertRow => ({
  id: `0190aaaa-0000-7000-8000-00000000000${siteId}`,
  eventId: "",
  created: 1,
  reviewStatus: "unreviewed",
  classLabel: null,
  message: null,
  shortMessage: null,
  alertType: "object",
  priority: null,
  priorityReason: null,
  recommendedAction: null,
  alertIqConfidence: null,
  observations: null,
  probability: null,
  sensorId: 7,
  siteId,
  orgId: 2,
  alertImageHeight: null,
  alertImageWidth: null,
  timezoneStr: null,
  auraCalloutTag: null,
  auraCalloutStatus: null,
  suppressFlag: null,
  filePath: "p",
  vaFilename: "v",
  s3Bucket: "b",
});

// enrich stub: drop storage fields, add fixed enriched fields (no network/db).
const enrich = async (rows: StreamAlertRow[]): Promise<VmsAlert[]> =>
  rows.map(({ filePath, vaFilename, s3Bucket, ...rest }) => ({ ...rest, sensorHumanName: "Cam", thumbnailUrl: "t", imageUrl: "i" }));

function stubServer(subscribed: Set<number>) {
  const published: { topic: string; data: string }[] = [];
  return {
    published,
    subscriberCount: (topic: string) => (subscribed.has(Number(topic.split(":")[1])) ? 1 : 0),
    publish: (topic: string, data: string) => {
      published.push({ topic, data });
      return 1;
    },
  };
}

describe("deliverBatch", () => {
  test("publishes one batched alert event per subscribed site", async () => {
    const server = stubServer(new Set([3]));
    await deliverBatch([streamRow(3), streamRow(3), streamRow(5)], server, enrich);
    expect(server.published).toHaveLength(1);
    expect(server.published[0]?.topic).toBe("site:3");
    const payload = JSON.parse(server.published[0]?.data ?? "{}");
    expect(payload.type).toBe("alert");
    expect(payload.alerts).toHaveLength(2);
    expect("filePath" in payload.alerts[0]).toBe(false);
  });

  test("skips sites with no local subscribers and never enriches them", async () => {
    const server = stubServer(new Set());
    let enrichCalls = 0;
    await deliverBatch([streamRow(3)], server, async rows => {
      enrichCalls++;
      return enrich(rows);
    });
    expect(server.published).toHaveLength(0);
    expect(enrichCalls).toBe(0);
  });

  test("does nothing for an empty batch", async () => {
    const server = stubServer(new Set([3]));
    await deliverBatch([], server, enrich);
    expect(server.published).toHaveLength(0);
  });
});

describe("deliverIsolating", () => {
  test("drops the row whose delivery throws and still delivers the rest", async () => {
    const server = stubServer(new Set([3, 5]));
    const poisonId = streamRow(5).id;
    const deliver = async (rows: StreamAlertRow[]) => {
      if (rows.some(r => r.id === poisonId)) {
        throw new Error("enrichment failed");
      }
      await deliverBatch(rows, server, enrich);
    };
    await deliverIsolating([streamRow(3), streamRow(5)], server, deliver);
    expect(server.published).toHaveLength(1);
    expect(server.published[0]?.topic).toBe("site:3");
  });

  test("never throws even when every row fails", async () => {
    const server = stubServer(new Set([3]));
    const deliver = async () => {
      throw new Error("always fails");
    };
    await deliverIsolating([streamRow(3), streamRow(3)], server, deliver);
    expect(server.published).toHaveLength(0);
  });
});
