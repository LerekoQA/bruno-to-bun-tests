import type { TgCall } from "./types";

export type TelegramOp = "getMe" | "getUpdates" | "getChat" | "sendMessage";

export type TelegramFailure = {
  status: 400 | 409 | 429 | 502 | 504;
  message: string;
};

export const BAD_TOKEN_MESSAGE = "Telegram did not recognise this token — open @BotFather, send /token, and copy it exactly";

/**
 * Maps a failed Telegram API call to a non-technical message safe to show to
 * clients. Never includes the token or raw URLs.
 */
export function mapTelegramFailure(op: TelegramOp, call: TgCall<unknown>): TelegramFailure {
  if (call.timedOut) {
    return { status: 504, message: "Telegram did not respond in time — please try again" };
  }
  if (call.httpStatus === 0) {
    return { status: 502, message: "Could not reach Telegram — please try again" };
  }

  const description = call.body?.ok === false ? (call.body.description ?? "") : "";

  if (call.httpStatus === 401 || (op === "getMe" && call.httpStatus === 404)) {
    return { status: 400, message: BAD_TOKEN_MESSAGE };
  }
  if (call.httpStatus === 400 && description.toLowerCase().includes("chat not found")) {
    return {
      status: 400,
      message: "The bot can't see that chat — add the bot to the group, send any message there, then try again",
    };
  }
  if (call.httpStatus === 403) {
    return { status: 400, message: "The bot has been removed or blocked from that chat — re-add it and try again" };
  }
  if (op === "getUpdates" && call.httpStatus === 409) {
    return { status: 409, message: "This bot is configured with a webhook elsewhere, so chat discovery isn't available for it" };
  }
  if (call.httpStatus === 429) {
    return { status: 429, message: "Telegram is rate-limiting this bot — wait a minute and try again" };
  }
  return { status: 502, message: "Telegram returned an unexpected error" };
}
