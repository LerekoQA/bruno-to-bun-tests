import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getEventByIdTs } from "@/db/queries/timescale/eventDetail";
import { canVmsAccessSites } from "@/guards/vmsAccess";
import type { VmsValidatedVariables } from "@/middleware/decodeVmsUser";
import { logger as baseLogger } from "@/util/logger";
import { buildEventDetailFromTimescale } from "@/util/timescaleEventDetail";
import { isUuidV7 } from "@/util/uuidv7";

const logger = baseLogger.child({ label: "VMS-EVENTS-ROUTER" });
const eventsRouter = new Hono<{ Variables: VmsValidatedVariables }>();

eventsRouter.get("/:id", zValidator("param", z.object({ id: z.string().refine(isUuidV7, "Expected a UUIDv7 event id") })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { id } = c.req.valid("param");

  try {
    const event = await getEventByIdTs(id);
    if (!event) {
      return c.json({ errorMessage: "Event not found" }, 404);
    }

    if (!(await canVmsAccessSites([event.siteId], userId, orgIds))) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    return c.json(await buildEventDetailFromTimescale(event));
  } catch (err) {
    logger.error(err);
    return c.json({ errorMessage: "Failed to get event" }, 500);
  }
});

export default eventsRouter;
