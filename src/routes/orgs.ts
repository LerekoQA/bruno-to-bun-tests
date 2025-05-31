import { zValidator } from "@hono/zod-validator";
import { and, eq, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod/v4";

import { db } from "../db";
import { defaultReturningOrgColumns, orgCreateDtoSchema, orgUpdateDtoSchema, orgs } from "../db/schemas/orgs";
import { populateDateUpdates } from "../db/utils";
import { ROOT_ORG_ID, canAccessOrg } from "../guards/orgAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import { ModelIdSchema } from "../models/common/modelId";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";
import { calculateOrgTree } from "../util/orgTree";
import { zQueryBool, zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "ORG-ROUTER" });
const orgsRouter = new Hono<{ Variables: ValidatedVariables }>();

// Create a new organization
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

    // Get parent organization to calculate orgTree and orgLevel
    const [parentOrg] = await db.select({ orgTree: orgs.orgTree, orgLevel: orgs.orgLevel }).from(orgs).where(eq(orgs.id, parentOrgId));

    if (!parentOrg) {
      return c.json({ message: "Parent organization not found" }, 404);
    }

    // First insert the organization to get the ID
    const [org] = await db
      .insert(orgs)
      .values({
        ...newOrg,
        orgLevel: parentOrg.orgLevel + 1,
        orgTree: Array(15).fill(-1), // Temporary value, will be updated below
      })
      .returning({ id: orgs.id });

    if (!org) {
      return c.json({ message: "Failed to create organization" }, 500);
    }

    // Calculate the new orgTree using the utility function
    const newOrgTree = calculateOrgTree(parentOrg.orgTree, org.id);

    // Update the organization with the correct orgTree
    const [updatedOrg] = await db
      .update(orgs)
      .set({ orgTree: newOrgTree })
      .where(eq(orgs.id, org.id))
      .returning(defaultReturningOrgColumns);

    if (!updatedOrg) {
      return c.json({ message: "Failed to update organization tree" }, 500);
    }

    logger.info(`Created organization ${updatedOrg.id} under parent ${parentOrgId}`);

    return c.json(updatedOrg, 201);
  },
);

// List all organizations that the user has access to
orgsRouter.get(
  "/",
  zValidator(
    "query",
    z.object({
      includeSubOrgs: zQueryBool.optional(),
      includeDisabled: zQueryBool.optional(),
    }),
  ),
  checkPermissions([Resource.Org, Permissions.Read]),
  async c => {
    const { includeSubOrgs, includeDisabled } = c.req.valid("query");
    const userEntryOrgId = c.var.user.entryOrgId;

    const conditions = [];

    // Filter based on user's access
    if (userEntryOrgId !== ROOT_ORG_ID) {
      if (includeSubOrgs) {
        // Include the user's org and all sub-orgs
        conditions.push(sql`${userEntryOrgId} = ANY(${orgs.orgTree}) OR ${orgs.id} = ${userEntryOrgId}`);
      } else {
        // Only include the user's direct org
        conditions.push(eq(orgs.id, userEntryOrgId));
      }
    }
    // If user has ROOT_ORG_ID access, they can see all orgs (no additional conditions)

    if (!includeDisabled) {
      conditions.push(eq(orgs.enabled, true), isNull(orgs.disabledDate));
    }

    const organizations = await db
      .select(defaultReturningOrgColumns)
      .from(orgs)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(orgs.orgLevel, orgs.name);

    return c.json(organizations);
  },
);

// Get detailed information on a specific organization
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

    const [organization] = await db.select(defaultReturningOrgColumns).from(orgs).where(eq(orgs.id, orgId));

    if (!organization) {
      return c.json({ message: "Organization not found" }, 404);
    }

    return c.json(organization);
  },
);

// Update an organization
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
      return c.json({ message: "Organization not found" }, 404);
    }

    logger.info(`Updated organization ${orgId}`);

    return c.json(updatedOrg);
  },
);

export default orgsRouter;
