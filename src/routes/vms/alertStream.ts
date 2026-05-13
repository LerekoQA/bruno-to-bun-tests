import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";

import { canVmsAccessSites } from "../../guards/vmsAccess";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";
import { zQueryArray, zQueryId, zQueryValidator } from "../../util/zodHelpers";
import { alertEventBus } from "../../streaming/eventBus";

const alertStreamRouter = new Hono<{ Variables: VmsValidatedVariables }>();

alertStreamRouter.get("/", zQueryValidator(z.object({ siteIds: zQueryArray(zQueryId) })), async c => {
  const { userId } = c.get("user");
  const { orgIds } = c.get("claims");
  const { siteIds } = c.req.valid("query");

  const siteAccess = await canVmsAccessSites(siteIds, userId, orgIds);
  if (!siteAccess) {
    return c.json({ errorMessage: "Forbidden" }, 403);
  }

  return streamSSE(c, async stream => {
    await stream.writeSSE({ data: "", event: "heartbeat" });

    const { promise, resolve } = Promise.withResolvers<void>();

    const unsubscribe = alertEventBus.subscribe(
      siteIds,
      alert => {
        stream
          .writeSSE({
            data: JSON.stringify(alert),
            event: "alert",
            id: alert.trackId,
          })
          .catch(resolve);
      },
      () => {
        stream.writeSSE({ data: "", event: "heartbeat" }).catch(resolve);
      },
    );

    stream.onAbort(resolve);
    await promise;
    unsubscribe();
  });
});

export default alertStreamRouter;
