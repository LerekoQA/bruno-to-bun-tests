import { z } from "zod/v4";

export enum UserRole {
  BillingAdmin = "billing_admin",
  BillingSysAdmin = "billing_sys_admin",
  BusinessIntelligence = "business_intelligence",
  BusinessIntelligenceAdmin = "business_intelligence_admin",
  ChangeTeleBot = "change_tele_bot",
  ClassifierJwt = "classifier_jwt",
  Default = "default",
  MoveSite = "move_site",
  OrgAdmin = "org_admin",
  SiteAdmin = "site_admin",
  Support = "support",
  SysAdmin = "sys_admin",
  Uat = "uat",
  UserAdmin = "user_admin",
  WebAlerts = "web_alerts",
  WebMuteControls = "web_mute_controls",
  WebAlertHistory = "web_alert_history",
  WebAlertEscalations = "web_alert_escalations",
  WebAlertCameraFilter = "web_alert_camera_filter",
  WebBulkActions = "web_bulk_actions",
  WebMuteOneHour = "web_mute_one_hour",
}

export const UserRoleEnum = z.enum(Object.values(UserRole) as [UserRole, ...UserRole[]]);
