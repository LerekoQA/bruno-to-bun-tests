import { Api, GrammyError } from "grammy";

import { baseUrlEnv } from "../util/config";
import { logger as baseLogger } from "../util/logger";
import { scrubToken } from "./logic";
import type { TgCall, TgChat, TgUpdate, TgUser } from "./types";

const logger = baseLogger.child({ label: "TELEGRAM-CLIENT" });

const BASE_URL = baseUrlEnv("DA_TELEGRAM_API_BASE_URL", "https://api.telegram.org");
const REQUEST_TIMEOUT_MS = 10_000;

// grammY's Node build types signals via the abort-controller shim; the native
// AbortSignal is runtime-compatible, so bridge the type mismatch once here.
type ApiSignal = NonNullable<Parameters<Api["getMe"]>[0]>;

// The bot token lives in the URL path, so nothing here may log a URL or a
// caught error without scrubbing it first.
async function callTelegram<T>(token: string, method: string, call: (api: Api, signal: ApiSignal) => Promise<T>): Promise<TgCall<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const api = new Api(token, { apiRoot: BASE_URL });
    const result = await call(api, controller.signal as unknown as ApiSignal);
    return { httpStatus: 200, body: { ok: true, result }, timedOut: false };
  } catch (err) {
    if (err instanceof GrammyError) {
      return {
        httpStatus: err.error_code,
        body: { ok: false, error_code: err.error_code, description: err.description },
        timedOut: false,
      };
    }
    const timedOut = controller.signal.aborted;
    logger.error(`Telegram ${method} request failed: ${scrubToken(String(err), token)}`);
    return { httpStatus: 0, body: null, timedOut };
  } finally {
    clearTimeout(timer);
  }
}

export function getMe(token: string): Promise<TgCall<TgUser>> {
  return callTelegram(token, "getMe", (api, signal) => api.getMe(signal));
}

// No offset is sent, so this never consumes updates from other readers.
export function getUpdates(token: string): Promise<TgCall<TgUpdate[]>> {
  return callTelegram(token, "getUpdates", (api, signal) =>
    api.getUpdates({ timeout: 0, limit: 100, allowed_updates: ["message", "my_chat_member"] }, signal),
  );
}

export function getChat(token: string, chatId: number | string): Promise<TgCall<TgChat>> {
  return callTelegram(token, "getChat", (api, signal) => api.getChat(chatId, signal));
}

export function sendMessage(token: string, chatId: number | string, text: string): Promise<TgCall<unknown>> {
  return callTelegram(token, "sendMessage", (api, signal) => api.sendMessage(chatId, text, undefined, signal));
}
