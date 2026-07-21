import { relations } from "drizzle-orm";
import { bigint, boolean, index, integer, jsonb, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";

import { orgs } from "./orgs";

// Mirrors deepalertutils3 TelegramBot (table owned by the python monorepo's
// alembic, revision 91b9ad7c7059) — no drizzle migration is generated here.
export const telegramBots = pgTable(
  "telegram_bot",
  {
    id: serial().primaryKey(),
    enabled: boolean().notNull().default(true),
    orgId: integer()
      .notNull()
      .references(() => orgs.id),
    name: varchar({ length: 128 }),
    botUsername: varchar({ length: 128 }),
    // Telegram bot IDs are well below 2^53, so plain numbers are safe.
    telegramBotId: bigint({ mode: "number" }).notNull().unique("uq_telegram_bot_telegram_bot_id"),
    // AES-256-GCM encrypted ("enc:v1:" via secretCrypto) — never serialized to clients.
    token: text().notNull(),
    tokenHint: varchar({ length: 32 }),
    meta: jsonb(),
    disabledDate: timestamp({ withTimezone: true }),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUpdated: timestamp({ withTimezone: true }).$onUpdateFn(() => new Date()),
  },
  table => [index("ix_telegram_bot_org_id").on(table.orgId)],
);

export const telegramBotsRelations = relations(telegramBots, ({ one }) => ({
  org: one(orgs, { fields: [telegramBots.orgId], references: [orgs.id] }),
}));
