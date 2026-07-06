import { describe, expect, test } from "bun:test";

import { autoEscalateKey, getAutoEscalatedUntil } from "../util/autoEscalate";

// Minimal stub for the Pick<RedisClient, "pttl"> slice getAutoEscalatedUntil depends on.
class StubRedis {
  pttls = new Map<string, number>();
  shouldThrow = false;

  async pttl(key: string) {
    if (this.shouldThrow) {
      throw new Error("simulated redis failure");
    }
    // -2 is what real Redis returns for a missing key.
    return this.pttls.get(key) ?? -2;
  }
}

describe("autoEscalateKey", () => {
  test("matches the redis key contract shared with python_monorepo", () => {
    expect(autoEscalateKey(42)).toBe("auto_escalate:site:42");
  });
});

describe("getAutoEscalatedUntil", () => {
  test("derives expiries from PTTL and omits keys with no active flag", async () => {
    const stub = new StubRedis();
    stub.pttls.set(autoEscalateKey(1), 60_000);
    // site 2 has no entry -> stub returns -2 (missing key)

    const before = Date.now();
    const result = await getAutoEscalatedUntil([1, 2], stub);

    const expiry = result.get(1);
    expect(expiry).toBeDefined();
    expect(expiry?.getTime()).toBeGreaterThanOrEqual(before + 60_000);
    expect(result.has(2)).toBe(false);
  });

  test("omits a key with no expiry set (PTTL -1)", async () => {
    const stub = new StubRedis();
    stub.pttls.set(autoEscalateKey(1), -1);

    const result = await getAutoEscalatedUntil([1], stub);

    expect(result.has(1)).toBe(false);
  });

  test("degrades to an empty map without rejecting when redis throws", async () => {
    const stub = new StubRedis();
    stub.shouldThrow = true;

    const result = await getAutoEscalatedUntil([1, 2], stub);

    expect(result.size).toBe(0);
  });
});
