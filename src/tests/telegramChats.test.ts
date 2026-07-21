import { describe, expect, test } from "bun:test";

import { extractGroupChats } from "../telegram/logic";
import type { TgChat, TgUpdate } from "../telegram/types";

let updateId = 0;
function message(chat: TgChat): TgUpdate {
  return { update_id: ++updateId, message: { chat } };
}
function memberUpdate(chat: TgChat, status: string): TgUpdate {
  return { update_id: ++updateId, my_chat_member: { chat, new_chat_member: { status } } };
}

const group: TgChat = { id: -100, type: "group", title: "Ops team" };
const supergroup: TgChat = { id: -200, type: "supergroup", title: "Alerts" };

describe("extractGroupChats", () => {
  test("returns empty for no updates", () => {
    expect(extractGroupChats([])).toEqual([]);
  });

  test("keeps group and supergroup chats, drops private and channel", () => {
    const chats = extractGroupChats([
      message(group),
      message(supergroup),
      message({ id: 1, type: "private", title: "DM" }),
      message({ id: -300, type: "channel", title: "Broadcast" }),
    ]);
    expect(chats).toEqual([
      { chatId: -100, title: "Ops team" },
      { chatId: -200, title: "Alerts" },
    ]);
  });

  test("dedupes by chat id and the latest title wins", () => {
    const chats = extractGroupChats([message(group), message({ ...group, title: "Ops team (renamed)" })]);
    expect(chats).toEqual([{ chatId: -100, title: "Ops team (renamed)" }]);
  });

  test("my_chat_member add surfaces the chat without any message", () => {
    expect(extractGroupChats([memberUpdate(group, "member")])).toEqual([{ chatId: -100, title: "Ops team" }]);
  });

  test("left/kicked removes the chat", () => {
    expect(extractGroupChats([message(group), memberUpdate(group, "left")])).toEqual([]);
    expect(extractGroupChats([message(group), memberUpdate(group, "kicked")])).toEqual([]);
  });

  test("re-add after a kick restores the chat", () => {
    const chats = extractGroupChats([message(group), memberUpdate(group, "kicked"), memberUpdate(group, "member")]);
    expect(chats).toEqual([{ chatId: -100, title: "Ops team" }]);
  });

  test("missing titles fall back to an empty string", () => {
    expect(extractGroupChats([message({ id: -400, type: "group" })])).toEqual([{ chatId: -400, title: "" }]);
  });
});
