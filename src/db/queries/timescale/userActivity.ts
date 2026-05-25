import { randomUUIDv7 } from "bun";

import type { ModelId } from "../../../models/common/modelId";
import { userActivity } from "../../schemas/timescale/userActivity";
import { timescale } from "../../timescale";

export interface InsertUserActivityParams {
  byUserId: ModelId;
  byUsername: string;
  byEntryOrgId?: ModelId;
  system?: string;
  actionType?: string;
  orgId?: ModelId;
  siteId?: ModelId;
  hubId?: ModelId;
  sensorId?: ModelId;
  userId?: ModelId;
  username?: string;
  alertEndPointId?: ModelId;
  alertEndPointType?: string;
  alertConfigId?: ModelId;
  reportGroupId?: ModelId;
  reportId?: ModelId;
  activityDetail?: Record<string, unknown>;
}

// Mirrors the ES user_activity doc minus the denormalised name columns
// (org_name, site_name, sensor_human_name) — not in the Timescale schema.
export async function insertUserActivity(params: InsertUserActivityParams): Promise<string> {
  const id = randomUUIDv7();
  await timescale.insert(userActivity).values({ ...params, id });
  return id;
}
