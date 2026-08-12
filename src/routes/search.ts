import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";

import { type RankedResult, searchAjaxHubs, searchHubs, searchOrgs, searchSensors, searchSites, searchUsers } from "../db/queries/search";
import { bypassResourceCheck } from "../middleware/authFailsafe";
import { testPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import type { ModelId } from "../models/common/modelId";
import { SearchEntityType, searchQuerySchema } from "../models/search";
import { Permissions, Resource } from "../models/user/permissions";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "SEARCH-ROUTER" });

const QUERY_LIMIT_MULTIPLIER = 3;

type EntityHandler = {
  permissions: [Resource, Permissions][];
  query: (q: string, orgId: ModelId, limit: number) => Promise<RankedResult[]>;
};

const entityHandlers: Record<SearchEntityType, EntityHandler> = {
  [SearchEntityType.Org]: { permissions: [[Resource.Org, Permissions.Read]], query: searchOrgs },
  [SearchEntityType.Site]: { permissions: [[Resource.Site, Permissions.Read]], query: searchSites },
  [SearchEntityType.Sensor]: { permissions: [[Resource.Sensor, Permissions.Read]], query: searchSensors },
  [SearchEntityType.Hub]: { permissions: [[Resource.Hub, Permissions.Read]], query: searchHubs },
  [SearchEntityType.Ajax]: { permissions: [[Resource.Hub, Permissions.Read]], query: searchAjaxHubs },
  [SearchEntityType.User]: {
    permissions: [
      [Resource.User, Permissions.Read],
      [Resource.Org, Permissions.Read],
    ],
    query: searchUsers,
  },
};

const searchRouter = new Hono<{ Variables: ValidatedVariables }>();

searchRouter.get(
  "/",
  // Permissions are checked per-entity-type below, so the global resource check must be bypassed
  bypassResourceCheck,
  zValidator("query", searchQuerySchema),
  async c => {
    const { q, types, limit } = c.req.valid("query");
    const { claims } = c.var;
    const entryOrgId = claims.entryOrgId;
    const roles = claims.roles;
    const queryLimit = limit * QUERY_LIMIT_MULTIPLIER;

    const permittedTypes = types.filter(type =>
      entityHandlers[type].permissions.every(([resource, permission]) => testPermissions([resource, permission], roles).success),
    );

    if (permittedTypes.length === 0) {
      return c.json({ results: [] });
    }

    try {
      const queryResults = await Promise.all(permittedTypes.map(type => entityHandlers[type].query(q, entryOrgId, queryLimit)));

      const ranked = queryResults.flat();
      ranked.sort((a, b) => b.rank - a.rank);
      const results = ranked.slice(0, limit).map(r => r.result);

      return c.json({ results });
    } catch (error) {
      logger.error("Search failed", error);
      return c.json({ errorMessage: "Search failed" }, 500);
    }
  },
);

export default searchRouter;
