import { eq } from "drizzle-orm";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { canAccessOrg } from "../guards/orgAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { mockDb } from "../mock/db/index";
import { jobCardsTable } from "../mock/db/jobCards";
import { mockJobCards } from "../mock/sceneIq";
import { Permissions, Resource } from "../models/user/permissions";
import { zEpochDate, zQueryArray, zQueryId, zQueryNumber, zQueryValidator } from "../util/zodHelpers";

const sceneIqRouter = new Hono<{ Variables: ValidatedVariables }>();

// TODO: Replace hardcoded response with real DB query once backend is implemented
sceneIqRouter.get(
  "/job-cards",
  zQueryValidator(
    z.object({
      orgId: zQueryId,
      jobCardTypes: zQueryArray(z.string()).optional(),
      maxNumberOfCards: zQueryNumber.pipe(z.number().int().positive()).optional(),
      statuses: zQueryArray(z.string()).optional(),
      startDatetime: zEpochDate.optional(),
      endDatetime: zEpochDate.optional(),
    }),
  ),
  checkPermissions([Resource.Event, Permissions.Read]),
  async c => {
    const { orgId } = c.req.valid("query");

    const orgAccess = await canAccessOrg(orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    return c.json({ jobCards: mockJobCards });
  },
);

// TODO: Replace with real DB update once backend is implemented.
sceneIqRouter.patch(
  "/job-cards/:id/status",
  zValidator("param", z.object({ id: z.string().uuid() })),
  zValidator("json", z.object({ status: z.string() })),
  checkPermissions([Resource.Event, Permissions.Read]),
  async c => {
    const { id } = c.req.valid("param");
    const { status } = c.req.valid("json");

    const [jobCard] = await mockDb.select().from(jobCardsTable).where(eq(jobCardsTable.id, id));
    if (!jobCard) {
      return c.json({ errorMessage: "Job card not found" }, 404);
    }

    const orgAccess = await canAccessOrg(jobCard.orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const [updated] = await mockDb.update(jobCardsTable).set({ status }).where(eq(jobCardsTable.id, id)).returning();
    if (!updated) {
      return c.json({ errorMessage: "Job card not found" }, 404);
    }

    return c.json({ id: updated.id, status: updated.status });
  },
);

export default sceneIqRouter;
