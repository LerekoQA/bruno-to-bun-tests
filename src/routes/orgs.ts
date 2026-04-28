import { z } from "@hono/zod-openapi";
import { zValidator } from "@hono/zod-validator";
import { and, arrayOverlaps, eq, isNull, or, type SQL } from "drizzle-orm";
import { Hono } from "hono";

import { db } from "../db";
import { defaultReturningOrgColumns, orgCreateDtoSchema, orgs, orgUpdateDtoSchema } from "../db/schemas/orgs";
import { arrayRemoveNulls, populateDateUpdates } from "../db/utils";
import { canAccessOrg } from "../guards/orgAccess";
import { ROOT_ORG_ID } from "../guards/shared";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { Permissions, Resource } from "../models/user/permissions";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { zQueryBool, zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "ORG-ROUTER" });
const orgsRouter = new Hono<{ Variables: ValidatedVariables }>();

// Create a new organisation
orgsRouter.post(
  "/",
  zValidator(
    "json",
    orgCreateDtoSchema.strict().extend({
      parentOrgId: ModelIdSchema,
    }),
  ),
  checkPermissions([Resource.Org, Permissions.Create]),
  async c => {
    const { parentOrgId, ...newOrg } = c.req.valid("json");
    addLogContext(c, { orgId: parentOrgId });

    const orgAccess = await canAccessOrg(parentOrgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    // Get parent organisation to calculate orgTree and orgLevel
    const [parentOrg] = await db
      .select({ orgTree: arrayRemoveNulls(orgs.orgTree), orgLevel: orgs.orgLevel })
      .from(orgs)
      .where(eq(orgs.id, parentOrgId));

    if (!parentOrg) {
      return c.json({ errorMessage: "Parent organisation not found" }, 404);
    }

    // First insert the organisation to get the ID
    const [org] = await db
      .insert(orgs)
      .values({
        ...newOrg,
        parentOrgId,
      })
      .returning(defaultReturningOrgColumns);

    if (!org) {
      return c.json({ errorMessage: "Failed to create organisation" }, 500);
    }

    logger.info(`Created organisation orgId=${org.id} under parent orgId=${parentOrgId}`);

    return c.json(org, 201);
  },
);

// List all organisations under the given organisation. If no orgId is provided, the user's entryOrgId will be used
// If includeSubOrgs is true, all organisations below the target org in the org tree will be included, otherwise only direct children will be included
orgsRouter.get(
  "/",
  zValidator(
    "query",
    z.object({
      orgId: zQueryId.optional(),
      includeSubOrgs: zQueryBool.optional(),
      includeDisabled: zQueryBool.optional(),
    }),
  ),
  checkPermissions([Resource.Org, Permissions.Read]),
  async c => {
    const { includeSubOrgs, includeDisabled, orgId } = c.req.valid("query");

    const targetId = orgId || c.var.user.entryOrgId;
    const orgAccess = await canAccessOrg(targetId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const isRootOrg = targetId === ROOT_ORG_ID;
    const conditions: (SQL | undefined)[] = [];

    if (includeSubOrgs) {
      // Root org includes all sub-orgs
      if (!isRootOrg) {
        conditions.push(or(arrayOverlaps(orgs.orgTree, [targetId]), eq(orgs.id, targetId)));
      }
    } else {
      if (!isRootOrg) {
        conditions.push(or(eq(orgs.id, targetId), eq(orgs.parentOrgId, targetId)));
      } else {
        // Direct descendants of the root have a parentOrgId of null
        // Also include the root org itself in the result set
        conditions.push(or(eq(orgs.id, ROOT_ORG_ID), isNull(orgs.parentOrgId)));
      }
    }

    if (!includeDisabled) {
      conditions.push(eq(orgs.enabled, true));
    }

    let organisations = await db
      .select(defaultReturningOrgColumns)
      .from(orgs)
      .where(conditions.length > 0 ? and(...conditions) : undefined);

    // Since we don't store root org id as a part of the tree, UI still requires showing the full path based on the orgLevel.
    // We are adding the root prefix to orgTree for root org request:
    if (isRootOrg) {
      organisations = organisations.map(org => ({ ...org, orgTree: [ROOT_ORG_ID, ...org.orgTree] }));
    }

    return c.json(organisations);
  },
);

// Get detailed information on a specific organisation
orgsRouter.get(
  "/:orgId",
  zValidator("param", z.object({ orgId: zQueryId })),
  checkPermissions([Resource.Org, Permissions.Read]),
  async c => {
    const { orgId } = c.req.valid("param");
    addLogContext(c, { orgId });

    const orgAccess = await canAccessOrg(orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const [organisation] = await db.select(defaultReturningOrgColumns).from(orgs).where(eq(orgs.id, orgId));

    if (!organisation) {
      return c.json({ errorMessage: "Organisation not found" }, 404);
    }

    return c.json(organisation);
  },
);

// Update an organisation
orgsRouter.patch(
  "/:orgId",
  zValidator("param", z.object({ orgId: zQueryId })),
  zValidator("json", orgUpdateDtoSchema.strict()),
  checkPermissions([Resource.Org, Permissions.Update]),
  async c => {
    const { orgId } = c.req.valid("param");
    addLogContext(c, { orgId });

    const updateData = c.req.valid("json");

    const orgAccess = await canAccessOrg(orgId, c);
    if (!orgAccess) {
      return c.json({ errorMessage: "Forbidden" }, 403);
    }

    const [updatedOrg] = await db
      .update(orgs)
      .set({ ...updateData, disabledDate: populateDateUpdates(updateData.enabled) })
      .where(eq(orgs.id, orgId))
      .returning(defaultReturningOrgColumns);

    if (!updatedOrg) {
      return c.json({ errorMessage: "Organisation not found" }, 404);
    }

    logger.info(`Updated organisation orgId=${orgId}`);

    return c.json(updatedOrg);
  },
);

export default orgsRouter;
