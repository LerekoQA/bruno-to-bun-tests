import { and, eq, exists } from "drizzle-orm";
import { db } from "../index";
import { alertEndPoints } from "../schemas/alertEndPoints";
import { sites } from "../schemas/sites";

// Check if a site has an enabled end point of the type "web"
export const hasEnabledWebEndPoint = exists(
  db
    .select({ id: alertEndPoints.id })
    .from(alertEndPoints)
    .where(and(eq(alertEndPoints.enabled, true), eq(alertEndPoints.siteId, sites.id), eq(alertEndPoints.endPointType, "web"))),
);
