import type { Logger } from "winston";

import { getUserById } from "../db/queries/user";
import {
  ActionType,
  type AddUserActivityDetail,
  type DeleteUserActivityDetail,
  type EditUserActivityDetail,
  type UserActivityModel,
  type UserActivityOptions,
} from "../models/elastic/userActivity";
import { convertCase } from "../util/cases";
import { indexUserActivity } from "./index";

import packageDef from "../../package.json";

const SYSTEM_NAME = packageDef.name;

function createUserActivity<T extends Record<string, unknown>>(actionType: ActionType, options: UserActivityOptions<T>): UserActivityModel {
  return {
    byUserId: options.byUserId,
    byUsername: options.byUsername,
    byEntryOrgId: options.byEntryOrgId,
    system: SYSTEM_NAME,
    actionType,
    orgId: options.orgId,
    orgName: options.orgName,
    userId: options.userId,
    username: options.username,
    created: new Date().toISOString(),
    strActivityDetail: JSON.stringify(convertCase(options.activityDetail, false)),
  };
}

export const createAddUserActivity = (options: UserActivityOptions<AddUserActivityDetail>) =>
  createUserActivity(ActionType.AddUser, options);

export const createEditUserActivity = (options: UserActivityOptions<EditUserActivityDetail>) =>
  createUserActivity(ActionType.EditUser, options);

export const createDeleteUserActivity = (options: UserActivityOptions<DeleteUserActivityDetail>) =>
  createUserActivity(ActionType.DeleteUser, options);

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
      createEditUserActivity({
        ...options,
        userId,
        username: user.username,
      }),
    );
  } catch (err) {
    logger.warn(err);
  }
}
