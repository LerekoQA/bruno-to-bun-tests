// Telegram Bot API wire types — only the fields this integration reads.

export type TgEnvelope<T> = { ok: true; result: T } | { ok: false; error_code: number; description?: string };

export type TgCall<T> = {
  httpStatus: number;
  body: TgEnvelope<T> | null;
  timedOut: boolean;
};

export type TgUser = {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  username?: string;
};

export type TgChat = {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
  title?: string;
};

export type TgChatMemberUpdate = {
  chat: TgChat;
  new_chat_member?: { status?: string };
};

export type TgUpdate = {
  update_id: number;
  message?: { chat: TgChat };
  my_chat_member?: TgChatMemberUpdate;
};
