import { beforeEach, describe, expect, mock, test } from "bun:test";

// In-memory stand-in for bun's RedisClient covering the commands the token
// store uses, with TTL bookkeeping so we can assert expiry behaviour
class FakeRedis {
  strings = new Map<string, string>();
  sets = new Map<string, Set<string>>();
  ttls = new Map<string, number>();
  failExpire = false;

  reset() {
    this.strings.clear();
    this.sets.clear();
    this.ttls.clear();
    this.failExpire = false;
  }

  async set(key: string, value: string, ...args: (string | number)[]) {
    this.strings.set(key, value);
    const exIdx = args.indexOf("EX");
    if (exIdx !== -1) {
      this.ttls.set(key, Number(args[exIdx + 1]));
    } else {
      // Plain SET removes any existing TTL, like real redis
      this.ttls.delete(key);
    }
    return "OK";
  }

  async get(key: string) {
    return this.strings.get(key) ?? null;
  }

  async del(key: string) {
    const existed = this.strings.delete(key) || this.sets.delete(key);
    this.ttls.delete(key);
    return existed ? 1 : 0;
  }

  async exists(key: string) {
    return this.strings.has(key) || this.sets.has(key) ? 1 : 0;
  }

  async expire(key: string, seconds: number) {
    if (this.failExpire) {
      throw new Error("simulated redis failure");
    }
    if (!this.strings.has(key) && !this.sets.has(key)) {
      return 0;
    }
    this.ttls.set(key, seconds);
    return 1;
  }

  async sadd(key: string, ...members: string[]) {
    const set = this.sets.get(key) ?? new Set<string>();
    this.sets.set(key, set);
    let added = 0;
    for (const m of members) {
      if (!set.has(m)) {
        set.add(m);
        added++;
      }
    }
    return added;
  }

  async srem(key: string, ...members: string[]) {
    const set = this.sets.get(key);
    if (!set) {
      return 0;
    }
    let removed = 0;
    for (const m of members) {
      if (set.delete(m)) {
        removed++;
      }
    }
    return removed;
  }

  async smembers(key: string) {
    return [...(this.sets.get(key) ?? [])];
  }
}

const fakeRedis = new FakeRedis();
// Keep the real module's other exports intact - replacing them breaks later
// test files in the same run that import from util/cache
const actualCache = await import("../util/cache");
mock.module("../util/cache", () => ({ ...actualCache, redis: fakeRedis }));

const { REFRESH_TOKEN_PREFIX, REFRESH_TOKEN_USER_PREFIX, lookupRefreshToken, revokeRefreshToken, storeRefreshToken } = await import(
  "../util/cache/refreshTokenStore"
);

const USER_ID = 42;
const HASH = "a".repeat(64);
const TTL = 86400;
const tokenKey = `${REFRESH_TOKEN_PREFIX}:${HASH}`;
const userSetKey = `${REFRESH_TOKEN_USER_PREFIX}:${USER_ID}`;

describe("storeRefreshToken", () => {
  beforeEach(() => {
    fakeRedis.reset();
  });

  test("writes the token key with a positive TTL", async () => {
    await storeRefreshToken(USER_ID, HASH, TTL);

    expect(fakeRedis.strings.get(tokenKey)).toBe(JSON.stringify({ userId: USER_ID }));
    expect(fakeRedis.ttls.get(tokenKey)).toBe(TTL);
    expect(fakeRedis.ttls.get(userSetKey)).toBe(TTL);
    expect(await fakeRedis.smembers(userSetKey)).toContain(HASH);
  });

  test("token key keeps its TTL even if a later command fails (BAC-169)", async () => {
    fakeRedis.failExpire = true;

    await expect(storeRefreshToken(USER_ID, HASH, TTL)).rejects.toThrow("simulated redis failure");

    // The TTL must have been attached atomically in the SET itself, so the
    // token can never be left in redis without an expiry
    expect(fakeRedis.strings.has(tokenKey)).toBe(true);
    expect(fakeRedis.ttls.get(tokenKey)).toBe(TTL);
  });

  test("prunes stale hashes from the user set", async () => {
    const staleHash = "b".repeat(64);
    await fakeRedis.sadd(userSetKey, staleHash);

    await storeRefreshToken(USER_ID, HASH, TTL);

    const members = await fakeRedis.smembers(userSetKey);
    expect(members).toContain(HASH);
    expect(members).not.toContain(staleHash);
  });
});

describe("lookupRefreshToken / revokeRefreshToken", () => {
  beforeEach(() => {
    fakeRedis.reset();
  });

  test("round-trips a stored token and revokes it", async () => {
    await storeRefreshToken(USER_ID, HASH, TTL);

    expect(await lookupRefreshToken(HASH)).toEqual({ userId: USER_ID });

    await revokeRefreshToken(HASH, USER_ID);
    expect(await lookupRefreshToken(HASH)).toBeNull();
    expect(await fakeRedis.smembers(userSetKey)).not.toContain(HASH);
  });
});
