import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getSiteBillingDataOriginName, getSiteOrgContext } from "../db/queries/sites";
import { logHubActivity } from "../elastic/userActivity";
import { canAccessSite } from "../guards/siteAccess";
import { getInternalApiClient } from "../internalApi/client";
import { checkPermissions } from "../middleware/checkPermissions";
import type { ValidatedContext, ValidatedVariables } from "../middleware/decodeUser";
import { ActionType } from "../models/elastic/userActivity";
import { hubManageRequestSchema, internalApiHubSchema } from "../models/internalApi/schema";
import { Permissions, Resource } from "../models/user/permissions";
import { ApiError, ForbiddenError, NotFoundError } from "../util/errors";
import { addLogContext, logger as baseLogger } from "../util/logger";
import { zQueryId } from "../util/zodHelpers";

const logger = baseLogger.child({ label: "HUB-ROUTER" });
const hubsRouter = new Hono<{ Variables: ValidatedVariables }>();

// Only wireguard hubs are managed here; other hub types still go through V1.
const WIREGUARD_HUB_DATA_ORIGIN = "wireguard_hub";

const hubQuerySchema = z.object({ siteId: zQueryId });
const hubIdStrParamSchema = z.object({ hubIdStr: z.string().min(1) });

// The internal API resolves the camera-bridge provider from the site's data origin, so the
// site is what we authorise against — and it gives us the org context for the activity log.
// NOTE: DeepAlert hubs can be "shared", meaning they do NOT have a site_id. However, they
// will likely never be managed here and always by V1 API. If other hubs are allowed to be
// "shared", we will address this here.
async function resolveHubSite(siteId: number, c: ValidatedContext) {
  if (!(await canAccessSite(siteId, c))) {
    throw new ForbiddenError("Forbidden");
  }

  const site = await getSiteOrgContext(siteId);
  if (!site.orgId) {
    throw new NotFoundError(`site ${siteId} not found`);
  }

  const dataOriginName = await getSiteBillingDataOriginName(siteId);
  if (dataOriginName !== WIREGUARD_HUB_DATA_ORIGIN) {
    throw new ApiError(`site ${siteId} is not billed as a ${WIREGUARD_HUB_DATA_ORIGIN}`, 400);
  }

  return { ...site, orgId: site.orgId };
}

function requireInternalApi() {
  const client = getInternalApiClient();
  if (!client) {
    throw new ApiError("Internal API is not configured", 501);
  }
  return client;
}

// Only statuses that describe the caller's request are forwarded — anything else (including
// 401/403 from our own credentials) is a bad gateway. The response body stays in our logs only.
const HUB_ERROR_MESSAGES: Record<number, string> = {
  400: "Invalid hub request",
  404: "Hub not found",
  409: "Hub already exists",
  422: "Invalid hub request",
};

async function assertHubOk(res: Response, action: string) {
  if (res.ok) {
    return;
  }
  const body = await res.text();
  logger.error(`Internal API ${action} failed`, { status: res.status, body });
  const message = HUB_ERROR_MESSAGES[res.status];
  throw message ? new ApiError(message, res.status) : new ApiError(`Failed to ${action}`, 502);
}

async function readHubResponse(res: Response, action: string) {
  await assertHubOk(res, action);
  return internalApiHubSchema.parse(await res.json());
}

hubsRouter.post("/", zValidator("json", hubManageRequestSchema), checkPermissions([Resource.Hub, Permissions.Create]), async c => {
  const { siteId, hubIdStr, location } = c.req.valid("json");
  addLogContext(c, { siteId, hubIdStr });

  const site = await resolveHubSite(siteId, c);
  const res = await requireInternalApi().createHub({ orgId: site.orgId, siteId, hubIdStr, location });
  const hub = await readHubResponse(res, "create hub");

  void logHubActivity(
    {
      actionType: ActionType.AddHub,
      byUserId: c.var.user.userId,
      byUsername: c.var.user.username,
      byEntryOrgId: c.var.user.entryOrgId,
      hubId: hub.id,
      hubIdStr: hub.hubIdStr,
      siteId,
      ...site,
      activityDetail: { typeStr: hub.typeStr, location: hub.location, enabled: hub.enabled },
    },
    logger,
  );

  return c.json(hub, 201);
});

hubsRouter.put("/", zValidator("json", hubManageRequestSchema), checkPermissions([Resource.Hub, Permissions.Update]), async c => {
  const { siteId, hubIdStr, location } = c.req.valid("json");
  addLogContext(c, { siteId, hubIdStr });

  const site = await resolveHubSite(siteId, c);
  const res = await requireInternalApi().updateHub({ orgId: site.orgId, siteId, hubIdStr, location });
  const hub = await readHubResponse(res, "update hub");

  void logHubActivity(
    {
      actionType: ActionType.EditHub,
      byUserId: c.var.user.userId,
      byUsername: c.var.user.username,
      byEntryOrgId: c.var.user.entryOrgId,
      hubId: hub.id,
      hubIdStr: hub.hubIdStr,
      siteId,
      ...site,
      activityDetail: { location: hub.location },
    },
    logger,
  );

  return c.json(hub);
});

hubsRouter.get(
  "/:hubIdStr",
  zValidator("param", hubIdStrParamSchema),
  zValidator("query", hubQuerySchema),
  checkPermissions([Resource.Hub, Permissions.Read]),
  async c => {
    const { hubIdStr } = c.req.valid("param");
    const { siteId } = c.req.valid("query");
    addLogContext(c, { siteId, hubIdStr });

    await resolveHubSite(siteId, c);
    const res = await requireInternalApi().getHub(hubIdStr, siteId);
    return c.json(await readHubResponse(res, "get hub"));
  },
);

hubsRouter.delete(
  "/:hubIdStr",
  zValidator("param", hubIdStrParamSchema),
  zValidator("query", hubQuerySchema),
  checkPermissions([Resource.Hub, Permissions.Delete]),
  async c => {
    const { hubIdStr } = c.req.valid("param");
    const { siteId } = c.req.valid("query");
    addLogContext(c, { siteId, hubIdStr });

    const site = await resolveHubSite(siteId, c);
    await assertHubOk(await requireInternalApi().deleteHub(hubIdStr, siteId), "delete hub");

    void logHubActivity(
      {
        actionType: ActionType.DeleteHub,
        byUserId: c.var.user.userId,
        byUsername: c.var.user.username,
        byEntryOrgId: c.var.user.entryOrgId,
        hubIdStr,
        siteId,
        ...site,
        activityDetail: {},
      },
      logger,
    );

    return c.body(null, 204);
  },
);

export default hubsRouter;
