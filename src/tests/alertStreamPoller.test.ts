import { describe, expect, test } from "bun:test";
import type { AlertChangeRow } from "../db/queries/timescale/alert";
import { pushChanges, summarizePushed } from "../realtime/alertStream/poller";

const ID1 = "0190aaaa-0000-7000-8000-000000000001";
const ID2 = "0190aaaa-0000-7000-8000-000000000002";
const ID3 = "0190aaaa-0000-7000-8000-000000000003";

const changeRow = (id: string, over: Partial<AlertChangeRow> = {}): AlertChangeRow =>
  ({
    id,
    lastUpdated: null,
    reviewId: null,
    reviewStatus: null,
    flagId: null,
    lastUpdatedBy: null,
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
    siteId: 3,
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
    ...over,
  }) as AlertChangeRow;

// Stub Redis: SET returns "OK" for unseen keys (NX), null for seen; records XADD payloads.
function stubRedis() {
  const seen = new Set<string>();
  const xadds: string[] = [];
  return {
    xadds,
    send(cmd: string, args: string[]): Promise<unknown> {
      if (cmd === "SET") {
        const key = args[0] ?? "";
        if (seen.has(key)) {
          return Promise.resolve(null);
        }
        seen.add(key);
        return Promise.resolve("OK");
      }
      if (cmd === "XADD") {
        const data = args[args.indexOf("data") + 1];
        if (data !== undefined) {
          xadds.push(data);
        }
        return Promise.resolve("1-0");
      }
      return Promise.resolve(null);
    },
  };
}

describe("pushChanges", () => {
  test("XADDs each unseen change once and returns the published rows", async () => {
    const redis = stubRedis();
    const published = await pushChanges([changeRow(ID1), changeRow(ID2)], redis);
    expect(published).toHaveLength(2);
    expect(redis.xadds).toHaveLength(2);
    const parsed = JSON.parse(redis.xadds[0] ?? "{}");
    expect(parsed.siteId).toBe(3);
    expect("filePath" in parsed).toBe(true); // stream row keeps storage fields
  });

  test("drops a change whose dedup key was already seen", async () => {
    const redis = stubRedis();
    await pushChanges([changeRow(ID1)], redis);
    const published = await pushChanges([changeRow(ID1)], redis);
    expect(published).toHaveLength(0);
    expect(redis.xadds).toHaveLength(1);
  });

  test("re-pushes the same alert when its review changes", async () => {
    const redis = stubRedis();
    await pushChanges([changeRow(ID1, { reviewId: "r1" })], redis);
    const published = await pushChanges([changeRow(ID1, { reviewId: "r2" })], redis);
    expect(published).toHaveLength(1);
  });

  test("returns nothing for an empty batch without touching redis", async () => {
    const redis = stubRedis();
    expect(await pushChanges([], redis)).toHaveLength(0);
    expect(redis.xadds).toHaveLength(0);
  });

  test("releases the dedup claim (DEL) when XADD fails, so the change can be re-pushed later", async () => {
    const dels: string[] = [];
    let claimedKey = "";
    const failingRedis = {
      send(cmd: string, args: string[]): Promise<unknown> {
        if (cmd === "SET") {
          claimedKey = args[0] ?? "";
          return Promise.resolve("OK");
        }
        if (cmd === "XADD") {
          return Promise.reject(new Error("redis unavailable"));
        }
        if (cmd === "DEL") {
          dels.push(args[0] ?? "");
          return Promise.resolve(1);
        }
        return Promise.resolve(null);
      },
    };
    const published = await pushChanges([changeRow(ID1)], failingRedis);
    expect(published).toHaveLength(0); // nothing was actually published
    expect(dels).toEqual([claimedKey]); // the claim it set is the claim it releases
  });

  test("a transient SET failure skips only that row, not the whole batch", async () => {
    const xadds: string[] = [];
    const flakyRedis = {
      send(cmd: string, args: string[]): Promise<unknown> {
        if (cmd === "SET") {
          return args[0]?.includes(ID1) ? Promise.reject(new Error("redis blip")) : Promise.resolve("OK");
        }
        if (cmd === "XADD") {
          xadds.push(args[args.indexOf("data") + 1] ?? "");
          return Promise.resolve("1-0");
        }
        return Promise.resolve(null);
      },
    };
    const published = await pushChanges([changeRow(ID1), changeRow(ID2)], flakyRedis);
    expect(published).toHaveLength(1); // ID2 still pushed despite ID1's SET rejecting
    expect(xadds).toHaveLength(1);
  });
});

describe("summarizePushed", () => {
  test("buckets by feed (flag > review > create) and lists unique sites", () => {
    const summary = summarizePushed([
      changeRow(ID1, { siteId: 3 }), // bare create
      changeRow(ID2, { siteId: 5, reviewId: "r1" }), // reviewed
      changeRow(ID3, { siteId: 3, flagId: "f1" }), // flagged
      changeRow("0190aaaa-0000-7000-8000-000000000004", { siteId: 3, reviewId: "r2", flagId: "f2" }), // flag wins over review
    ]);
    expect(summary).toContain("created=1");
    expect(summary).toContain("reviewed=1");
    expect(summary).toContain("flagged=2");
    expect(summary).toContain("sites: 3, 5");
  });
});
