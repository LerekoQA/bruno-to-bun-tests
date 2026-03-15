import { zValidator } from "@hono/zod-validator";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";

import { db } from "../../db";
import { users } from "../../db/schemas/users";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { UserPreferencesSchema } from "../../models/vms/userPreferences";
import { logger as baseLogger } from "../../util/logger";

const logger = baseLogger.child({ label: "VMS-PREFERENCES" });

const preferencesRouter = new Hono<{ Variables: VmsValidatedVariables }>();

preferencesRouter.get("/", async c => {
  const { userId } = c.get("user");

  try {
    const [user] = await db.select({ meta: users.meta }).from(users).where(eq(users.id, userId)).limit(1);

    const meta = user?.meta as Record<string, unknown> | null;
    const stored = meta?.alertGuiRewrite ?? {};
    // Parse through schema so defaults are applied for any missing fields
    const preferences = UserPreferencesSchema.parse(stored);
    return c.json({ preferences });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to fetch preferences" }, 500);
  }
});

preferencesRouter.post("/", zValidator("json", UserPreferencesSchema), async c => {
  const { userId } = c.get("user");
  const preferences = c.req.valid("json");

  try {
    // Merge alertGuiRewrite into existing meta JSONB, preserving other keys
    const preferencesJson = JSON.stringify(preferences);
    await db.execute(
      sql`UPDATE deepalert_user SET meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('alertGuiRewrite', ${preferencesJson}::jsonb) WHERE id = ${userId}`,
    );

    return c.json({ preferences });
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to save preferences" }, 500);
  }
});

export default preferencesRouter;
