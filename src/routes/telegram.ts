import { zValidator } from "@hono/zod-validator";
import type { Context } from "hono";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";

import {
  getBotById,
  getBotByTelegramBotId,
  getBotsForOrg,
  getBotsForSite,
  getBotUsageCounts,
  getEndpointsReferencingBot,
  insertBot,
  updateBot,
} from "../db/queries/telegramBots";
import { populateDateUpdates } from "../db/utils";
import { canAccessOrg } from "../guards/orgAccess";
import { canAccessSite } from "../guards/siteAccess";
import { checkPermissions, testPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { botIdParamSchema, createBotSchema, listBotsQuerySchema, testBotSchema, updateBotSchema } from "../models/telegram/schema";
import { Permissions, Resource } from "../models/user/permissions";
import { getChat, getMe, getUpdates, sendMessage } from "../telegram/client";
import { mapTelegramFailure } from "../telegram/errors";
import { extractGroupChats, toBotDto, tokenHint } from "../telegram/logic";
import { decryptTelegramSecret, encryptTelegramSecret } from "../telegram/secrets";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "TELEGRAM-ROUTER" });
const telegramRouter = new Hono<{ Variables: ValidatedVariables }>();

type Ctx = Context<{ Variables: ValidatedVariables }>;

type TelegramBotRow = NonNullable<Awaited<ReturnType<typeof getBotById>>>;
type BotEnv = { Variables: ValidatedVariables & { bot: TelegramBotRow } };

// Loads the :botId bot and enforces org access. Returning a response here halts
// the chain, so handlers can rely on c.var.bot being present.
const requireAccessibleBot = createMiddleware<BotEnv>(async (c, next) => {
  const bot = await getBotById(Number(c.req.param("botId")));
  if (!bot) {
    return c.json({ message: "Bot not found" }, 404);
  }
  // Hono's Context is invariant over Variables, so the extended env isn't
  // assignable to the guard's ValidatedContext despite carrying a superset.
  if (!(await canAccessOrg(bot.orgId, c as unknown as Ctx))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  c.set("bot", bot);
  return next();
});

// Drizzle wraps the driver error as `cause`, so the SQLSTATE lives one level down.
function pgErrorCode(err: unknown): string | undefined {
  let current = err;
  while (typeof current === "object" && current !== null) {
    if ("code" in current && typeof (current as { code: unknown }).code === "string") {
      return (current as { code: string }).code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

const isUniqueViolation = (err: unknown) => pgErrorCode(err) === "23505";
const isForeignKeyViolation = (err: unknown) => pgErrorCode(err) === "23503";

// A bot still referenced by enabled alert endpoints must not be disabled,
// whether via DELETE or PATCH {enabled: false}.
async function rejectIfBotInUse(botId: number, c: Context<BotEnv>) {
  const endpoints = await getEndpointsReferencingBot(botId);
  if (!endpoints.length) {
    return null;
  }
  return c.json(
    {
      message: `This bot is still used by ${endpoints.length} alert endpoint(s) — remove it from those endpoints first`,
      data: { endpoints },
    },
    400,
  );
}

telegramRouter.get("/bots", zValidator("query", listBotsQuerySchema), async c => {
  const { orgId, siteId } = c.req.valid("query");

  let bots: Awaited<ReturnType<typeof getBotsForOrg>> | null;
  if (orgId !== undefined) {
    if (!testPermissions([Resource.Org, Permissions.Read], c.var.claims.roles).success || !(await canAccessOrg(orgId, c))) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    bots = await getBotsForOrg(orgId);
  } else if (siteId !== undefined) {
    // siteId mode: site operators pick from bots owned by any org in the
    // site's ancestry, so this checks Site read rather than Org read.
    if (!testPermissions([Resource.Site, Permissions.Read], c.var.claims.roles).success || !(await canAccessSite(siteId, c))) {
      return c.json({ errorMessage: "Unauthorized" }, 401);
    }
    bots = await getBotsForSite(siteId);
    if (bots === null) {
      return c.json({ message: "Site not found" }, 404);
    }
  } else {
    // Unreachable: the schema's refine enforces exactly one of orgId/siteId.
    return c.json({ message: "Provide exactly one of orgId or siteId" }, 400);
  }

  const usage = await getBotUsageCounts(bots.map(bot => bot.id));
  return c.json({ data: bots.map(bot => toBotDto(bot, usage.get(bot.id) ?? 0)) });
});

telegramRouter.post("/bots", checkPermissions([Resource.Org, Permissions.Create]), zValidator("json", createBotSchema), async c => {
  const { orgId, name, token } = c.req.valid("json");
  logger.debug(`create bot: orgId=${orgId} name=${name} tokenHint=${tokenHint(token)}`);
  if (!(await canAccessOrg(orgId, c))) {
    logger.debug(`create bot: org ${orgId} not accessible (entryOrgId=${c.var.claims.entryOrgId})`);
    return c.json({ error: "Unauthorized" }, 401);
  }

  const me = await getMe(token);
  if (!me.body?.ok) {
    const { status, message } = mapTelegramFailure("getMe", me);
    logger.warn(`create bot: getMe failed (http ${me.httpStatus}): ${message}`);
    return c.json({ message }, status);
  }
  logger.debug(`create bot: getMe ok, telegramBotId=${me.body.result.id} username=${me.body.result.username}`);

  const botValues = {
    orgId,
    name,
    botUsername: me.body.result.username ?? null,
    telegramBotId: me.body.result.id,
    token: await encryptTelegramSecret(token),
    tokenHint: tokenHint(token),
  };

  logger.debug(`create bot: token encrypted, checking for existing row with telegramBotId=${me.body.result.id}`);
  const existing = await getBotByTelegramBotId(me.body.result.id);
  if (existing?.enabled) {
    logger.debug(`This bot is already registered as '${existing.name ?? existing.botUsername}'`);
    return c.json({ message: "This bot is already registered to an organization" }, 400);
  }
  if (existing) {
    // telegram_bot_id is globally unique and delete is soft, so re-registering
    // a disabled bot revives the row under the requesting org.
    const revived = await updateBot(existing.id, { ...botValues, enabled: true, disabledDate: null });
    return c.json({ data: toBotDto(revived, 0) });
  }

  try {
    const bot = await insertBot(botValues);
    return c.json({ data: toBotDto(bot, 0) });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return c.json({ message: "This bot is already registered" }, 400);
    }
    if (isForeignKeyViolation(err)) {
      return c.json({ message: "Organisation not found" }, 400);
    }
    throw err;
  }
});

telegramRouter.patch(
  "/bots/:botId",
  checkPermissions([Resource.Org, Permissions.Update]),
  zValidator("param", botIdParamSchema),
  zValidator("json", updateBotSchema),
  requireAccessibleBot,
  async c => {
    const { botId } = c.req.valid("param");
    const { name, enabled, token } = c.req.valid("json");
    const bot = c.var.bot;

    if (enabled === false) {
      const inUseResponse = await rejectIfBotInUse(botId, c);
      if (inUseResponse) {
        return inUseResponse;
      }
    }

    const values: Parameters<typeof updateBot>[1] = {
      name,
      enabled,
      disabledDate: populateDateUpdates(enabled),
    };

    if (token !== undefined) {
      const me = await getMe(token);
      if (!me.body?.ok) {
        const { status, message } = mapTelegramFailure("getMe", me);
        return c.json({ message }, status);
      }
      if (me.body.result.id !== bot.telegramBotId) {
        const username = me.body.result.username ? `@${me.body.result.username}` : "another bot";
        return c.json(
          { message: `This token belongs to a different bot (${username}) — to switch bots, add it as a new bot instead` },
          400,
        );
      }
      values.token = await encryptTelegramSecret(token);
      values.tokenHint = tokenHint(token);
      values.botUsername = me.body.result.username ?? bot.botUsername;
    }

    const updated = await updateBot(botId, values);
    const usage = await getBotUsageCounts([botId]);
    return c.json({ data: toBotDto(updated, usage.get(botId) ?? 0) });
  },
);

telegramRouter.delete(
  "/bots/:botId",
  checkPermissions([Resource.Org, Permissions.Delete]),
  zValidator("param", botIdParamSchema),
  requireAccessibleBot,
  async c => {
    const { botId } = c.req.valid("param");

    const inUseResponse = await rejectIfBotInUse(botId, c);
    if (inUseResponse) {
      return inUseResponse;
    }

    await updateBot(botId, { enabled: false, disabledDate: new Date() });
    return c.json({ message: "Bot disabled" });
  },
);

telegramRouter.post(
  "/bots/:botId/test",
  checkPermissions([Resource.Org, Permissions.Update]),
  zValidator("param", botIdParamSchema),
  zValidator("json", testBotSchema),
  requireAccessibleBot,
  async c => {
    const { chatId, sendMessage: shouldSend } = c.req.valid("json");

    const token = await decryptTelegramSecret(c.var.bot.token);

    const me = await getMe(token);
    if (!me.body?.ok) {
      const { status, message } = mapTelegramFailure("getMe", me);
      return c.json({ message }, status);
    }

    let chatTitle: string | undefined;
    let messageSent = false;
    if (chatId !== undefined) {
      const chat = await getChat(token, chatId);
      if (!chat.body?.ok) {
        const { status, message } = mapTelegramFailure("getChat", chat);
        return c.json({ message }, status);
      }
      chatTitle = chat.body.result.title;

      if (shouldSend) {
        const sent = await sendMessage(token, chatId, "DeepAlert test message — your bot is working.");
        if (!sent.body?.ok) {
          const { status, message } = mapTelegramFailure("sendMessage", sent);
          return c.json({ message }, status);
        }
        messageSent = true;
      }
    }

    return c.json({ data: { botUsername: me.body.result.username ?? null, chatTitle, messageSent } });
  },
);

telegramRouter.get(
  "/bots/:botId/chats",
  checkPermissions([Resource.Org, Permissions.Update]),
  zValidator("param", botIdParamSchema),
  requireAccessibleBot,
  async c => {
    const { botId } = c.req.valid("param");

    const token = await decryptTelegramSecret(c.var.bot.token);
    const updates = await getUpdates(token);
    if (!updates.body?.ok) {
      const { status, message } = mapTelegramFailure("getUpdates", updates);
      logger.warn(`getUpdates failed for bot ${botId}: ${message}`);
      return c.json({ message }, status);
    }

    return c.json({
      data: {
        chats: extractGroupChats(updates.body.result),
        note: "Only groups with recent activity are shown — send any message in the group and refresh.",
      },
    });
  },
);

export default telegramRouter;
