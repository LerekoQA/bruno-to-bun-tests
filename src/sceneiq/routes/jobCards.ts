import { Hono } from "hono";

import { listJobCards } from "../../db/queries/timescale/jobCard";
import { canAccessOrg } from "../../guards/orgAccess";
import { checkPermissions } from "../../middleware/checkPermissions";
import type { ValidatedVariables } from "../../middleware/decodeUser";
import { Permissions, Resource } from "../../models/user/permissions";
import { addLogContext, logger as baseLogger } from "../../util/logger";
import { zQueryValidator } from "../../util/zodHelpers";
import { MOCK_JOB_CARD_LIST } from "../../mock/sceneIqJobCards";
import { JobCardListQuerySchema, SCENEIQ_MOCK_DEFAULT } from "../models/jobCardList";

const logger = baseLogger.child({ label: "SCENEIQ-ROUTER" });
const jobCardsRouter = new Hono<{ Variables: ValidatedVariables }>();

// Phase 1 is read-only: one request returns the full flat job card incl. polygons.
// Operator write endpoints (status / audit / zone-save) are next phase.
jobCardsRouter.get("/", zQueryValidator(JobCardListQuerySchema), checkPermissions([Resource.Event, Permissions.Read]), async c => {
  const { orgId, mock } = c.req.valid("query");
  addLogContext(c, { orgId });

  try {
    const orgAccess = await canAccessOrg(orgId, c);
    if (!orgAccess) {
      logger.warn(`Forbidden access to job cards orgId=${orgId}`);
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    // FE-dev toggle: ?mock=true (or env DA_SCENEIQ_MOCK_DATA) returns a static list so the
    // endpoint stays usable while the timescale DB is unreachable. Default: real data.
    if (mock ?? SCENEIQ_MOCK_DEFAULT) {
      return c.json(MOCK_JOB_CARD_LIST);
    }

    // Real data: job_card (timescale) with identity resolved from the main DB, filtered by org.
    return c.json(await listJobCards(orgId));
  } catch (err) {
    logger.error(`Failed to list job cards orgId=${orgId}:`, err);
    return c.json({ errorMessage: "Failed to list job cards" }, 500);
  }
});

export default jobCardsRouter;
