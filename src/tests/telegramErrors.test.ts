import { describe, expect, test } from "bun:test";

import { BAD_TOKEN_MESSAGE, mapTelegramFailure } from "../telegram/errors";
import type { TgCall } from "../telegram/types";

function failed(httpStatus: number, description?: string): TgCall<unknown> {
  return { httpStatus, body: { ok: false, error_code: httpStatus, description }, timedOut: false };
}

describe("mapTelegramFailure", () => {
  test("timeout maps to 504 try-again", () => {
    const result = mapTelegramFailure("getMe", { httpStatus: 0, body: null, timedOut: true });
    expect(result.status).toBe(504);
    expect(result.message).toContain("did not respond in time");
  });

  test("network failure maps to 502", () => {
    const result = mapTelegramFailure("getMe", { httpStatus: 0, body: null, timedOut: false });
    expect(result.status).toBe(502);
    expect(result.message).toContain("Could not reach Telegram");
  });

  test("401 on getMe maps to the BotFather message", () => {
    expect(mapTelegramFailure("getMe", failed(401, "Unauthorized"))).toEqual({ status: 400, message: BAD_TOKEN_MESSAGE });
  });

  test("404 on getMe maps to the BotFather message", () => {
    expect(mapTelegramFailure("getMe", failed(404, "Not Found")).message).toBe(BAD_TOKEN_MESSAGE);
  });

  test("401 on other ops maps to the BotFather message (revoked token)", () => {
    expect(mapTelegramFailure("sendMessage", failed(401, "Unauthorized"))).toEqual({ status: 400, message: BAD_TOKEN_MESSAGE });
  });

  test("404 on other ops does not claim a bad token", () => {
    expect(mapTelegramFailure("getChat", failed(404, "Not Found")).message).not.toBe(BAD_TOKEN_MESSAGE);
  });

  test("chat not found maps to add-the-bot guidance", () => {
    const result = mapTelegramFailure("getChat", failed(400, "Bad Request: chat not found"));
    expect(result.status).toBe(400);
    expect(result.message).toContain("add the bot to the group");
  });

  test("403 maps to removed/blocked guidance", () => {
    const result = mapTelegramFailure("sendMessage", failed(403, "Forbidden: bot was kicked from the group chat"));
    expect(result.status).toBe(400);
    expect(result.message).toContain("removed or blocked");
  });

  test("409 on getUpdates maps to the webhook explanation", () => {
    const result = mapTelegramFailure("getUpdates", failed(409, "Conflict: can't use getUpdates method while webhook is active"));
    expect(result.status).toBe(409);
    expect(result.message).toContain("webhook");
  });

  test("429 maps to rate-limit guidance", () => {
    const result = mapTelegramFailure("sendMessage", failed(429, "Too Many Requests"));
    expect(result.status).toBe(429);
    expect(result.message).toContain("rate-limiting");
  });

  test("unknown errors fall back to 502 without leaking details", () => {
    const result = mapTelegramFailure("getMe", failed(500, "Internal Server Error bot123:SECRET"));
    expect(result.status).toBe(502);
    expect(result.message).not.toContain("SECRET");
  });
});
