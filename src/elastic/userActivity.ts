import type { Logger } from "winston";
import packageDef from "../../package.json";
import { getUserById } from "../db/queries/user";
import {
  ActionType,
  type AddUserActivityDetail,
  type BulkUpdateAlertsActivityDetail,
  type DeleteUserActivityDetail,
  type EditSensorActivityDetail,
  type EditSensorActivityOptions,
  type EditUserActivityDetail,
  type JobCardActionActivityDetail,
  type JobCardActionActivityOptions,
  type UserActivityModel,
  type UserActivityOptions,
} from "../models/elastic/userActivity";
import { convertCase } from "../util/cases";
import { indexUserActivity } from "./index";

const SYSTEM_NAME = packageDef.name;

type BulkUpdateAlertsActivityOptions = {
  byUserId: number;
  byUsername: string;
  byEntryOrgId?: number;
  activityDetail: BulkUpdateAlertsActivityDetail;
};

// Returns [esModel, rawActivityDetail] — the ES model carries the
// stringified detail; the raw detail is forwarded to the Timescale dual-write.
function createUserActivity<T extends Record<string, unknown>>(
  actionType: ActionType,
  options: UserActivityOptions<T>,
): [UserActivityModel, T] {
  const { activityDetail, ...rest } = options;
  const activity: UserActivityModel = {
    ...rest,
    system: SYSTEM_NAME,
    actionType,
    created: new Date().toISOString(),
    strActivityDetail: JSON.stringify(convertCase(activityDetail, false)),
  };
  return [activity, activityDetail];
}

export const createAddUserActivity = (options: UserActivityOptions<AddUserActivityDetail>) =>
  createUserActivity(ActionType.AddUser, options);

export const createEditUserActivity = (options: UserActivityOptions<EditUserActivityDetail>) =>
  createUserActivity(ActionType.EditUser, options);

export const createDeleteUserActivity = (options: UserActivityOptions<DeleteUserActivityDetail>) =>
  createUserActivity(ActionType.DeleteUser, options);

export const createBulkUpdateAlertsActivity = (options: BulkUpdateAlertsActivityOptions): UserActivityModel => ({
  byUserId: options.byUserId,
  byUsername: options.byUsername,
  byEntryOrgId: options.byEntryOrgId,
  system: SYSTEM_NAME,
  actionType: ActionType.BulkUpdateAlerts,
  created: new Date().toISOString(),
  strActivityDetail: JSON.stringify(convertCase(options.activityDetail, false)),
});

/**
 * Fire-and-forget log of a bulk-alert update for operator-activity reports.
 * Errors are swallowed so they never bubble back into the request path.
 */
export async function logBulkUpdateAlertsActivity(options: BulkUpdateAlertsActivityOptions, logger: Logger): Promise<void> {
  try {
    await indexUserActivity(createBulkUpdateAlertsActivity(options));
  } catch (err) {
    logger.warn(`Failed to log bulk-alert-update activity: ${err}`);
  }
}

// Returns [esModel, rawActivityDetail] — see createUserActivity above. Without the tuple/spread,
// indexUserActivity's second arg is never passed and activity_detail never lands in Timescale.
export const createEditSensorActivity = (options: EditSensorActivityOptions): [UserActivityModel, EditSensorActivityDetail] => [
  {
    byUserId: options.byUserId,
    byUsername: options.byUsername,
    byEntryOrgId: options.byEntryOrgId,
    sensorId: options.sensorId,
    orgId: options.orgId,
    siteId: options.siteId,
    system: SYSTEM_NAME,
    actionType: ActionType.EditSensor,
    created: new Date().toISOString(),
    strActivityDetail: JSON.stringify(convertCase(options.activityDetail, false)),
  },
  options.activityDetail,
];

// Fire-and-forget: errors are swallowed, never bubble into the request path.
export async function logEditSensorActivity(options: EditSensorActivityOptions, logger: Logger): Promise<void> {
  try {
    await indexUserActivity(...createEditSensorActivity(options));
  } catch (err) {
    logger.warn(`Failed to log sensor-edit activity: ${err}`);
  }
}

export const createJobCardActionActivity = (options: JobCardActionActivityOptions): [UserActivityModel, JobCardActionActivityDetail] => [
  {
    byUserId: options.byUserId,
    byUsername: options.byUsername,
    byEntryOrgId: options.byEntryOrgId,
    orgId: options.orgId,
    system: SYSTEM_NAME,
    actionType: ActionType.SceneiqJobCardAction,
    created: new Date().toISOString(),
    strActivityDetail: JSON.stringify(convertCase(options.activityDetail, false)),
  },
  options.activityDetail,
];

// Fire-and-forget: errors are swallowed, never bubble into the request path.
export async function logJobCardActionActivity(options: JobCardActionActivityOptions, logger: Logger): Promise<void> {
  try {
    await indexUserActivity(...createJobCardActionActivity(options));
  } catch (err) {
    logger.warn(`Failed to log job-card-action activity: ${err}`);
  }
}

/**
 * Logs an edit user activity to Elasticsearch.
 * Fetches the user by ID to get the username, then indexes the activity.
 * Errors are caught and logged, so this can be called fire-and-forget style.
 */
export async function logEditUserActivity(
  userId: number,
  options: Omit<UserActivityOptions<EditUserActivityDetail>, "userId" | "username">,
  logger: Logger,
): Promise<void> {
  try {
    const user = await getUserById(userId, false, false);
    if (!user) {
      logger.warn(`Error logging user activity: User ${userId} not found`);
      return;
    }
    await indexUserActivity(
      ...createEditUserActivity({
        ...options,
        userId,
        username: user.username,
      }),
    );
  } catch (err) {
    logger.warn(err);
  }
}
