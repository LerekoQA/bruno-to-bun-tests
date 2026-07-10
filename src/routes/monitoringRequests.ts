import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";

import { canAccessOrg } from "../guards/orgAccess";
import { updateResourceCheckFlag } from "../guards/shared";
import { canAccessSite } from "../guards/siteAccess";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedVariables } from "../middleware/decodeUser";
import {
  monitoringAcceptBodySchema,
  monitoringMessagesBodySchema,
  monitoringRejectBodySchema,
  monitoringTypeParamSchema,
} from "../models/monitoringRequests/schema";
import { Permissions, Resource } from "../models/user/permissions";
import { getMonitoringProvider } from "../monitoringRequests/registry";
import { addLogContext, logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "MONITORING-REQUESTS-ROUTER" });
const monitoringRequestsRouter = new Hono<{ Variables: ValidatedVariables }>();

monitoringRequestsRouter.post(
  "/:type/messages",
  zValidator("param", monitoringTypeParamSchema),
  zValidator("json", monitoringMessagesBodySchema),
  checkPermissions([Resource.Event, Permissions.Read]),
  async c => {
    const { type } = c.req.valid("param");
    const body = c.req.valid("json");
    addLogContext(c, { monitoringType: type });

    try {
      const orgAccessGranted = await canAccessOrg(body.orgId, c);
      if (!orgAccessGranted) {
        return c.json({ errorMessage: "Access to the specified org is denied" }, 403);
      }

      const provider = getMonitoringProvider(type);
      if (!provider) {
        return c.json({ errorMessage: `${type} monitoring provider is not configured` }, 501);
      }
      updateResourceCheckFlag(c, true);
      const { data, status } = await provider.fetchMessages(body);
      return c.json(data, status as 200);
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

monitoringRequestsRouter.post(
  "/:type/accept",
  zValidator("param", monitoringTypeParamSchema),
  zValidator("json", monitoringAcceptBodySchema),
  checkPermissions([Resource.Event, Permissions.Create]),
  async c => {
    const { type } = c.req.valid("param");
    const body = c.req.valid("json");
    addLogContext(c, { monitoringType: type });

    try {
      const orgAccessGranted = await canAccessOrg(body.orgId, c);
      if (!orgAccessGranted) {
        return c.json({ errorMessage: "Access to the specified org is denied" }, 403);
      }

      const siteAccessGranted = await canAccessSite(body.siteId, c);
      if (!siteAccessGranted) {
        return c.json({ errorMessage: "Access to the specified site is denied" }, 403);
      }

      const provider = getMonitoringProvider(type);
      if (!provider) {
        return c.json({ errorMessage: `${type} monitoring provider is not configured` }, 501);
      }
      updateResourceCheckFlag(c, true);
      const { data, status } = await provider.acceptRequest(body);
      return c.json(data, status as 200);
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

monitoringRequestsRouter.post(
  "/:type/reject",
  zValidator("param", monitoringTypeParamSchema),
  zValidator("json", monitoringRejectBodySchema),
  checkPermissions([Resource.Event, Permissions.Create]),
  async c => {
    const { type } = c.req.valid("param");
    const body = c.req.valid("json");
    addLogContext(c, { monitoringType: type });

    try {
      const orgAccessGranted = await canAccessOrg(body.orgId, c);
      if (!orgAccessGranted) {
        return c.json({ errorMessage: "Access to the specified org is denied" }, 403);
      }

      const provider = getMonitoringProvider(type);
      if (!provider) {
        return c.json({ errorMessage: `${type} monitoring provider is not configured` }, 501);
      }
      updateResourceCheckFlag(c, true);
      const { data, status } = await provider.rejectRequest(body);
      return c.json(data, status as 200);
    } catch (err) {
      logger.error(err);
      return c.json({ errorMessage: "Internal server error" }, 500);
    }
  },
);

export default monitoringRequestsRouter;
