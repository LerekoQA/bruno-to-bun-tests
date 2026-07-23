import { and, count, eq, inArray, sql } from "drizzle-orm";

import { ROOT_ORG_ID } from "@/guards/shared";
import type { ModelId } from "@/models/common/modelId";

import { db } from "../index";
import { alertEndPoints } from "../schemas/alertEndPoints";
import { sites } from "../schemas/sites";
import { telegramBots } from "../schemas/telegramBots";
import { arrayRemoveNulls } from "../utils";

// alert_end_point.meta->>'bot_id' as text — works whether the GUI stores the
// bot id as a JSON number or string.
const endpointBotIdExpr = sql<string>`${alertEndPoints.meta}->>'bot_id'`;

export async function getBotsForOrg(orgId: ModelId) {
  return db.select().from(telegramBots).where(eq(telegramBots.orgId, orgId));
}

// Enabled bots whose owner org is the site's org or one of its ancestors
// (site.orgTree is self + ancestors, null-padded, root omitted — so ROOT_ORG_ID
// is added explicitly: root-owned bots are usable by every site).
export async function getBotsForSite(siteId: ModelId) {
  const [site] = await db
    .select({ orgId: sites.orgId, orgTree: arrayRemoveNulls(sites.orgTree) })
    .from(sites)
    .where(eq(sites.id, siteId));
  if (!site) {
    return null;
  }
  const orgIds = [...new Set([site.orgId, ROOT_ORG_ID, ...site.orgTree])];
  return db
    .select()
    .from(telegramBots)
    .where(and(inArray(telegramBots.orgId, orgIds), eq(telegramBots.enabled, true)));
}

export async function getBotUsageCounts(botIds: number[]): Promise<Map<number, number>> {
  if (!botIds.length) {
    return new Map();
  }
  const rows = await db
    .select({ botId: endpointBotIdExpr, n: count() })
    .from(alertEndPoints)
    .where(and(eq(alertEndPoints.enabled, true), inArray(endpointBotIdExpr, botIds.map(String))))
    .groupBy(endpointBotIdExpr);
  return new Map(rows.map(row => [Number(row.botId), row.n]));
}

export async function getEndpointsReferencingBot(botId: number) {
  return db
    .select({ id: alertEndPoints.id, name: alertEndPoints.name, siteId: alertEndPoints.siteId })
    .from(alertEndPoints)
    .where(and(eq(alertEndPoints.enabled, true), eq(endpointBotIdExpr, String(botId))));
}

export async function getBotById(botId: number) {
  const [bot] = await db.select().from(telegramBots).where(eq(telegramBots.id, botId));
  return bot;
}

export async function getBotByTelegramBotId(telegramBotId: number) {
  const [bot] = await db.select().from(telegramBots).where(eq(telegramBots.telegramBotId, telegramBotId));
  return bot;
}

export async function insertBot(values: typeof telegramBots.$inferInsert) {
  const [bot] = await db.insert(telegramBots).values(values).returning();
  if (!bot) {
    throw new Error("telegram bot insert returned no row");
  }
  return bot;
}

export async function updateBot(botId: number, values: Partial<typeof telegramBots.$inferInsert>) {
  const [bot] = await db.update(telegramBots).set(values).where(eq(telegramBots.id, botId)).returning();
  if (!bot) {
    throw new Error(`telegram bot ${botId} disappeared during update`);
  }
  return bot;
}
