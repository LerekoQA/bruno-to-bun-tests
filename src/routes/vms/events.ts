import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { canVmsAccessSites } from "../../guards/vmsAccess";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { logger as baseLogger } from "../../util/logger";
import { buildEventDetailFromTimescale, fetchEventDetailCoreFromTimescale } from "../../util/timescaleEventDetail";
import { isUuidV7 } from "../../util/uuidv7";

const logger = baseLogger.child({ label: "VMS-EVENTS-ROUTER" });
const eventsRouter = new Hono<{ Variables: VmsValidatedVariables }>();

eventsRouter.get("/:id", zValidator("param", z.object({ id: z.string().refine(isUuidV7, "Expected a UUIDv7 event id") })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { id } = c.req.valid("param");

  try {
    const core = await fetchEventDetailCoreFromTimescale(id);
    if (!core) {
      return c.json({ errorMessage: "Event not found" }, 404);
    }

    if (!(await canVmsAccessSites([core.event.siteId], userId, orgIds))) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    return c.json(await buildEventDetailFromTimescale(core));
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to get event" }, 500);
  }
});

export default eventsRouter;
