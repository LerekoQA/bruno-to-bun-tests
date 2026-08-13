import { z } from "@hono/zod-openapi";
import {
  accountKeyholderCreateDtoSchema,
  accountKeyholderReorderDtoSchema,
  accountKeyholderSecretFieldSchema,
  accountKeyholderUpdateDtoSchema,
} from "db/schemas/accountKeyholders.ts";
import { siteDetailsUpdateDtoSchema } from "db/schemas/sites.ts";

import type { WithOldFields } from "@/util/types";

import { type ModelId, ModelIdSchema } from "../common/modelId";
import type { ExclusionZone } from "../sensorExclusionZones";
import type { UserRole } from "../user/userRole.enum";

export enum ActionType {
  AddUser = "add_user",
  EditUser = "edit_user",
  DeleteUser = "delete_user",
  DdnsProvision = "ddns_provision",
  WireguardAction = "wireguard_action",
  BulkUpdateAlerts = "bulk_update_alerts",
  // Matches the "edit_sensor" action_type the legacy V1 system already writes.
  EditSensor = "edit_sensor",
  SceneiqJobCardAction = "sceneiq_job_card_action",
  EditSite = "edit_site",
  AccountKeyholderAction = "account_keyholder_action",
  // Match the action_types the legacy V1 manage_hub endpoint already writes.
  AddHub = "add_hub",
  EditHub = "edit_hub",
  DeleteHub = "delete_hub",
  // VMS (Alerting Web Interface) actions; values match what legacy V1 alerting_rest_server writes.
  Login = "login",
  RevokeRefreshToken = "revoke_refresh_token",
  Mute = "mute",
  Unmute = "unmute",
  AlertEmailExport = "alert_email_export",
  AlertTelegramExport = "alert_telegram_export",
  Unknown = "unknown",
}

export const ActionTypeEnum = z.enum(Object.values(ActionType) as [ActionType, ...ActionType[]]);

// We will use a transform to convert from snake_case to camelCase, so the zod object will be defined in camelCase
export const UserActivitySchema = z.object({
  actionType: ActionTypeEnum.catch(ActionType.Unknown),
  byUserId: z.number().int(),
  byUsername: z.string(),
  created: z.iso.datetime(),
  // Optional fields that will depend on the type of activity
  alertConfigId: z.number().int().optional(),
  alertEndPointId: z.number().int().optional(),
  alertEndPointType: z.string().optional(),
  byEntryOrgId: z.number().int().optional(),
  hubId: z.number().int().optional(),
  hubIdStr: z.string().optional(),
  orgId: z.number().int().optional(),
  orgName: z.string().optional(),
  orgTree: z.number().int().optional(),
  reportGroupId: z.number().int().optional(),
  reportId: z.number().int().optional(),
  sensorHumanName: z.string().optional(),
  sensorId: z.number().int().optional(),
  sensorIdStr: z.string().optional(),
  siteId: z.number().int().optional(),
  siteName: z.string().optional(),
  strActivityDetail: z.string().optional(),
  system: z.string().optional(),
  userId: z.number().int().optional(),
  username: z.string().optional(),
});

export type UserActivityModel = z.infer<typeof UserActivitySchema>;

export type AddUserActivityDetail = {
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  contactNumber?: string | null;
  roles: UserRole[];
  enabled: boolean;
  jobDescription?: string | null;
  alertWebRoles?: UserRole[];
};

export type DeleteUserActivityDetail = AddUserActivityDetail & {
  userId: number;
};

// Activity detail for editing a user is similar to adding a user, with the following adjustments:
// - All fields are optional
// - Roles are edited per entry org, so we use a nested object to define the roles for the entry org instead of the "roles" field
// - Each field has an "old" version to track changes
export type EditUserActivityDetail = WithOldFields<
  Omit<Partial<AddUserActivityDetail>, "roles"> & { entryOrg?: { entryOrgId: number; roles: UserRole[] } }
>;

export type BulkUpdateAlertsActivityDetail = {
  status: string;
  note: string;
  alertCount: number;
  siteIds: number[];
  succeeded: number;
  failed: number;
};

// Records whichever fields a sensor edit changed, so each is optional.
export type EditSensorActivityDetail = {
  motionExclusionZones?: ExclusionZone[];
  talkbackEnabled?: boolean;
  // Links back to the job card, when triggered by SceneIQ's Apply action.
  jobCardId?: string;
};

export type EditSensorActivityOptions = {
  byUserId: number;
  byUsername: string;
  byEntryOrgId?: number;
  sensorId: number;
  orgId?: number;
  siteId?: number;
  activityDetail: EditSensorActivityDetail;
};

// SceneIQ job-card action (apply/pause/reject) - unlike EditSensor, no sensor is necessarily
// touched (pause/reject only change job_card.status), so this is its own activity type.
export type JobCardActionActivityDetail = {
  jobCardId: string;
  action: string;
  note?: string;
  unpauseAt?: string;
  rejectReasons?: string[];
};

export type JobCardActionActivityOptions = {
  byUserId: number;
  byUsername: string;
  byEntryOrgId?: number;
  orgId?: number;
  activityDetail: JobCardActionActivityDetail;
};

export enum EditSiteActivityField {
  Details = "details",
  AlertIq = "alert_iq",
  NxCloudCredential = "nx_cloud_credential",
}

export const editSiteActivityDetailSchema = z.discriminatedUnion("field", [
  z.object({
    field: z.literal(EditSiteActivityField.Details),
    data: siteDetailsUpdateDtoSchema,
  }),
  z.object({
    field: z.literal(EditSiteActivityField.AlertIq),
    data: z.object({ enabled: z.boolean() }),
  }),
  // Never carries the refresh token or password, only what identifies the credential.
  z.object({
    field: z.literal(EditSiteActivityField.NxCloudCredential),
    data: z.object({ cloudSystemId: z.string() }),
  }),
]);

export type EditSiteActivityDetail = z.infer<typeof editSiteActivityDetailSchema>;

export type EditSiteActivityOptions = {
  byUserId: ModelId;
  byUsername: string;
  byEntryOrgId?: ModelId;
  siteId: ModelId;
  siteName?: string;
  orgId?: ModelId;
  orgName?: string;
  activityDetail: EditSiteActivityDetail;
};

export type HubActivityOptions = {
  actionType: ActionType.AddHub | ActionType.EditHub | ActionType.DeleteHub;
  byUserId: ModelId;
  byUsername: string;
  byEntryOrgId?: ModelId;
  hubId?: ModelId;
  hubIdStr: string;
  siteId: ModelId;
  siteName?: string;
  orgId?: ModelId;
  orgName?: string;
  activityDetail: Record<string, unknown>;
};

export enum AccountKeyholderActivityAction {
  Create = "create",
  Update = "update",
  Delete = "delete",
  Reorder = "reorder",
  Reveal = "reveal",
}

export const accountKeyholderActionDetailSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal(AccountKeyholderActivityAction.Create),
    accountKeyholderId: ModelIdSchema.optional(),
    data: accountKeyholderCreateDtoSchema,
  }),
  z.object({
    action: z.literal(AccountKeyholderActivityAction.Update),
    accountKeyholderId: ModelIdSchema.optional(),
    data: accountKeyholderUpdateDtoSchema,
  }),
  z.object({
    action: z.literal(AccountKeyholderActivityAction.Delete),
    accountKeyholderId: ModelIdSchema.optional(),
  }),
  z.object({
    action: z.literal(AccountKeyholderActivityAction.Reorder),
    data: accountKeyholderReorderDtoSchema,
  }),
  z.object({
    action: z.literal(AccountKeyholderActivityAction.Reveal),
    accountKeyholderId: ModelIdSchema,
    field: accountKeyholderSecretFieldSchema,
  }),
]);

export type AccountKeyholderActionDetail = z.infer<typeof accountKeyholderActionDetailSchema>;

export type AccountKeyholderActionOptions = {
  byUserId: ModelId;
  byUsername: string;
  byEntryOrgId?: ModelId;
  siteId: ModelId;
  siteName?: string;
  orgId?: ModelId;
  orgName?: string;
  activityDetail: AccountKeyholderActionDetail;
};

export type VmsUserActivityContext = Partial<
  Pick<
    UserActivityModel,
    "userId" | "username" | "orgId" | "orgName" | "siteId" | "siteName" | "sensorId" | "sensorIdStr" | "sensorHumanName"
  >
>;

export type UserActivityOptions<T extends Record<string, unknown>> = {
  byUserId: number;
  byUsername: string;
  byEntryOrgId?: number;
  userId: number;
  orgId: number;
  orgName?: string;
  username: string;
  activityDetail: T;
};
