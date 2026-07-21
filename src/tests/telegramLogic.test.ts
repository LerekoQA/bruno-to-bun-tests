import { describe, expect, test } from "bun:test";

import { telegramTokenSchema } from "../models/telegram/schema";
import { scrubToken, toBotDto, tokenHint } from "../telegram/logic";

const TOKEN = "123456789:AAFxK9dQzXvB7hYw3mN2pL5tR8uJ6sC4eGk";

describe("tokenHint", () => {
  test("returns the last four characters", () => {
    expect(tokenHint(TOKEN)).toBe("4eGk");
  });

  test("handles very short strings", () => {
    expect(tokenHint("ab")).toBe("ab");
  });
});

describe("scrubToken", () => {
  test("replaces every occurrence of the token", () => {
    const text = `HTTPError: 401 at https://api.telegram.org/bot${TOKEN}/getMe (${TOKEN})`;
    const scrubbed = scrubToken(text, TOKEN);
    expect(scrubbed).not.toContain(TOKEN);
    expect(scrubbed).toContain("***4eGk");
  });

  test("leaves text without the token unchanged", () => {
    expect(scrubToken("plain error", TOKEN)).toBe("plain error");
  });

  test("empty token is a no-op", () => {
    expect(scrubToken("some text", "")).toBe("some text");
  });
});

describe("toBotDto", () => {
  const row = {
    id: 7,
    orgId: 3,
    name: "Alerts bot",
    botUsername: "my_alert_bot",
    telegramBotId: 123456789,
    tokenHint: "4eGk",
    enabled: true,
  };

  test("exposes exactly the public fields — never a token", () => {
    const dto = toBotDto({ ...row, token: "enc:v1:secret" } as typeof row, 2);
    expect(Object.keys(dto).sort()).toEqual(["botUsername", "enabled", "id", "inUseCount", "name", "orgId", "telegramBotId", "tokenHint"]);
    expect(dto).not.toHaveProperty("token");
    expect(dto.inUseCount).toBe(2);
  });
});

describe("telegramTokenSchema", () => {
  test("accepts a realistic BotFather token", () => {
    expect(telegramTokenSchema.safeParse(TOKEN).success).toBe(true);
  });

  test.each(["", "not-a-token", "123456789", "123:short", ` ${TOKEN}`, `${TOKEN} `])("rejects %j", value => {
    expect(telegramTokenSchema.safeParse(value).success).toBe(false);
  });
});
