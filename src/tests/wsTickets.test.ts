import { beforeEach, describe, expect, mock, test } from "bun:test";

// In-memory stand-in for bun's RedisClient covering the commands the ticket
// store uses, with TTL bookkeeping so we can assert expiry is set atomically
class FakeRedis {
  strings = new Map<string, string>();
  ttls = new Map<string, number>();

  reset() {
    this.strings.clear();
    this.ttls.clear();
  }

  async set(key: string, value: string, ...args: (string | number)[]) {
    this.strings.set(key, value);
    const exIdx = args.indexOf("EX");
    if (exIdx !== -1) {
      this.ttls.set(key, Number(args[exIdx + 1]));
    } else {
      this.ttls.delete(key);
    }
    return "OK";
  }

  async getdel(key: string) {
    const value = this.strings.get(key) ?? null;
    this.strings.delete(key);
    this.ttls.delete(key);
    return value;
  }
}

const fakeRedis = new FakeRedis();
// Keep the real module's other exports intact - replacing them breaks later
// test files in the same run that import from util/cache
const actualCache = await import("../util/cache");
mock.module("../util/cache", () => ({ ...actualCache, redis: fakeRedis }));

const { issueTicket, redeemTicket, TICKET_TTL_SECONDS, WS_TICKET_PREFIX } = await import("../realtime/tickets");

const PAYLOAD = {
  userId: 42,
  orgIds: [1, 2, 3],
  firstName: "Ada",
  lastName: "Lovelace",
  tokenExp: 1_800_000_000,
};

describe("issueTicket", () => {
  beforeEach(() => {
    fakeRedis.reset();
  });

  test("stores the payload in redis under the ticket key with the ticket TTL", async () => {
    const ticket = await issueTicket(PAYLOAD);

    const key = `${WS_TICKET_PREFIX}:${ticket}`;
    expect(fakeRedis.strings.get(key)).toBe(JSON.stringify(PAYLOAD));
    expect(fakeRedis.ttls.get(key)).toBe(TICKET_TTL_SECONDS);
  });

  test("issues a distinct ticket per call", async () => {
    const a = await issueTicket(PAYLOAD);
    const b = await issueTicket(PAYLOAD);
    expect(a).not.toBe(b);
  });
});

describe("redeemTicket", () => {
  beforeEach(() => {
    fakeRedis.reset();
  });

  test("returns the stored payload", async () => {
    const ticket = await issueTicket(PAYLOAD);
    expect(await redeemTicket(ticket)).toEqual(PAYLOAD);
  });

  test("is single-use: a second redemption returns null", async () => {
    const ticket = await issueTicket(PAYLOAD);
    await redeemTicket(ticket);
    expect(await redeemTicket(ticket)).toBeNull();
  });

  test("returns null for an unknown ticket", async () => {
    expect(await redeemTicket("not-a-real-ticket")).toBeNull();
  });

  test("returns null when the stored payload is not valid JSON", async () => {
    fakeRedis.strings.set(`${WS_TICKET_PREFIX}:corrupt`, "not-json{");
    expect(await redeemTicket("corrupt")).toBeNull();
  });

  test("returns null when the stored payload fails schema validation", async () => {
    fakeRedis.strings.set(`${WS_TICKET_PREFIX}:bad-shape`, JSON.stringify({ userId: "not-a-number", orgIds: [1] }));
    expect(await redeemTicket("bad-shape")).toBeNull();
  });

  test("round-trips a payload without tokenExp", async () => {
    const { tokenExp: _tokenExp, ...withoutExp } = PAYLOAD;
    const ticket = await issueTicket(withoutExp);
    expect(await redeemTicket(ticket)).toEqual(withoutExp);
  });
});
