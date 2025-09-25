import { z } from "zod";

export enum UserRole {
  BusinessIntelligence = "business_intelligence",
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
