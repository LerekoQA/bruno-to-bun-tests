import { zValidator } from "@hono/zod-validator";
import { type SQL, and, eq, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod/v4";

import { db } from "../db";
import { defaultReturningOrgColumns, orgCreateDtoSchema, orgUpdateDtoSchema, orgs } from "../db/schemas/orgs";
import { arrayRemoveNulls, populateDateUpdates } from "../db/utils";
import { ROOT_ORG_ID, canAccessOrg } from "../guards/orgAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";
import { calculateOrgTree, isParentOrg } from "../util/orgTree";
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

    // Check that the current user has access to the parent org
    const orgAccess = await canAccessOrg(parentOrgId, c.var.user.entryOrgId);
    if (!orgAccess) {
      return c.json({ message: "Forbidden" }, 403);
    }

    // Get parent organisation to calculate orgTree and orgLevel
    const [parentOrg] = await db
      .select({ orgTree: arrayRemoveNulls(orgs.orgTree), orgLevel: orgs.orgLevel })
      .from(orgs)
      .where(eq(orgs.id, parentOrgId));

    if (!parentOrg) {
      return c.json({ message: "Parent organisation not found" }, 404);
    }

    // First insert the organisation to get the ID
    const [org] = await db
      .insert(orgs)
      .values({
        ...newOrg,
        orgLevel: parentOrg.orgLevel + 1,
        orgTree: Array(15).fill(-1), // Temporary value, will be updated below
      })
      .returning({ id: orgs.id });

    if (!org) {
      return c.json({ message: "Failed to create organisation" }, 500);
    }

    // Calculate the new orgTree using the utility function
    const newOrgTree = calculateOrgTree(parentOrg.orgTree, org.id);

    // Update the organisation with the correct orgTree
    const [updatedOrg] = await db
      .update(orgs)
      .set({ orgTree: newOrgTree })
      .where(eq(orgs.id, org.id))
      .returning(defaultReturningOrgColumns);

    if (!updatedOrg) {
      return c.json({ message: "Failed to update organisation tree" }, 500);
    }

    logger.info(`Created organisation ${updatedOrg.id} under parent ${parentOrgId}`);

    return c.json(updatedOrg, 201);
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

    // Check that the current user has access to this org
    if (orgId) {
      const orgAccess = await canAccessOrg(orgId, c.var.user.entryOrgId);
      if (!orgAccess) {
        return c.json({ message: "Forbidden" }, 403);
      }
    }
    const targetId = orgId || c.var.user.entryOrgId;
    const isRootOrg = targetId === ROOT_ORG_ID;
    const conditions: SQL[] = [];

    if (includeSubOrgs) {
      // Root org includes all sub-orgs
      if (!isRootOrg) {
        conditions.push(sql`${targetId} = ANY(${orgs.orgTree}) OR ${orgs.id} = ${targetId}`);
      }
    } else {
      // Filter the same way for now, and strip out sub-orgs
      if (!isRootOrg) {
        conditions.push(sql`${targetId} = ANY(${orgs.orgTree}) OR ${orgs.id} = ${targetId}`);
      } else {
        // Direct descendants of the root have a single non-null value in orgTree (their orgId)
        conditions.push(eq(sql`array_length(${arrayRemoveNulls(orgs.orgTree)}, 1)`, 1));
      }
    }

    if (!includeDisabled) {
      conditions.push(eq(orgs.enabled, true), isNull(orgs.disabledDate));
    }

    let organisations = await db
      .select(defaultReturningOrgColumns)
      .from(orgs)
      .where(conditions.length > 0 ? and(...conditions) : undefined);

    if (!isRootOrg && !includeSubOrgs) {
      // Filter out sub-orgs that aren't direct children. In future we will do this on the SQL side instead
      organisations = organisations.filter(org => isParentOrg(targetId, org.orgTree));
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

    // Check that the current user has access to this org
    const orgAccess = await canAccessOrg(orgId, c.var.user.entryOrgId);
    if (!orgAccess) {
      return c.json({ message: "Forbidden" }, 403);
    }

    const [organisation] = await db.select(defaultReturningOrgColumns).from(orgs).where(eq(orgs.id, orgId));

    if (!organisation) {
      return c.json({ message: "Organisation not found" }, 404);
    }

    return c.json(organisation);
  },
);

// Update an organisation
orgsRouter.put(
  "/:orgId",
  zValidator("param", z.object({ orgId: zQueryId })),
  zValidator("json", orgUpdateDtoSchema.strict()),
  checkPermissions([Resource.Org, Permissions.Update]),
  async c => {
    const { orgId } = c.req.valid("param");
    const updateData = c.req.valid("json");

    // Check that the current user has access to this org
    const orgAccess = await canAccessOrg(orgId, c.var.user.entryOrgId);
    if (!orgAccess) {
      return c.json({ message: "Forbidden" }, 403);
    }

    const [updatedOrg] = await db
      .update(orgs)
      .set({ ...updateData, disabledDate: populateDateUpdates(updateData.enabled) })
      .where(eq(orgs.id, orgId))
      .returning(defaultReturningOrgColumns);

    if (!updatedOrg) {
      return c.json({ message: "Organisation not found" }, 404);
    }

    logger.info(`Updated organisation ${orgId}`);

    return c.json(updatedOrg);
  },
);

export default orgsRouter;
