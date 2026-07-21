import type { TgUpdate } from "./types";

export function tokenHint(token: string): string {
  return token.slice(-4);
}

export function scrubToken(text: string, token: string): string {
  if (!token) {
    return text;
  }
  return text.replaceAll(token, `***${tokenHint(token)}`);
}

export type DiscoveredChat = { chatId: number; title: string };

/**
 * Distinct group/supergroup chats the bot can currently see, from getUpdates.
 * Updates are processed in order: the latest title wins, and a my_chat_member
 * update where the bot was left/kicked removes the chat (a later re-add
 * restores it).
 */
export function extractGroupChats(updates: TgUpdate[]): DiscoveredChat[] {
  const chats = new Map<number, string>();
  for (const update of updates) {
    const member = update.my_chat_member;
    if (member) {
      const { chat } = member;
      if (chat.type === "group" || chat.type === "supergroup") {
        const status = member.new_chat_member?.status;
        if (status === "left" || status === "kicked") {
          chats.delete(chat.id);
        } else {
          chats.set(chat.id, chat.title ?? "");
        }
      }
    }
    const messageChat = update.message?.chat;
    if (messageChat && (messageChat.type === "group" || messageChat.type === "supergroup")) {
      chats.set(messageChat.id, messageChat.title ?? "");
    }
  }
  return [...chats.entries()].map(([chatId, title]) => ({ chatId, title }));
}

export type BotRow = {
  id: number;
  orgId: number;
  name: string | null;
  botUsername: string | null;
  telegramBotId: number;
  tokenHint: string | null;
  enabled: boolean;
};

export type BotDto = BotRow & { inUseCount: number };

// The single serialization point for bot rows — the encrypted token column
// must never cross it.
export function toBotDto(row: BotRow, inUseCount: number): BotDto {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    botUsername: row.botUsername,
    telegramBotId: row.telegramBotId,
    tokenHint: row.tokenHint,
    enabled: row.enabled,
    inUseCount,
  };
}
