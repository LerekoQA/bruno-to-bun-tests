import { z } from "@hono/zod-openapi";
import { intersection } from "es-toolkit/array";

export enum UserRole {
  BusinessIntelligence = "business_intelligence",
  Default = "default",
  HubActivation = "hub_activation",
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
  WebAuraAlertEscalations = "web_aura_alert_escalations",
  WebBulkDismissAction = "web_bulk_dismiss_action",
  WebAlertCameraFilter = "web_alert_camera_filter",
  WebBulkActions = "web_bulk_actions",
  WebMuteOneHour = "web_mute_one_hour",
  WebSupervisor = "web_supervisor",
}

export const UserRoleEnum = z.enum(Object.values(UserRole) as [UserRole, ...UserRole[]]);

export function canAssignRoles(userRoles: UserRole[], adminUserRoles: UserRole[]) {
  // For now, just mimic the entirely non-hierarchical behaviour of the V1 API: Users can only assign other users to roles that they possess.
  // SysAdmin can assign any role to any user
  return adminUserRoles.includes(UserRole.SysAdmin) || intersection(userRoles, adminUserRoles).length === userRoles.length;
}

// This should probably be determined by the database, but for now just assume anything starting with "web_" is a web role
export function isWebRole(role: UserRole) {
  return role.startsWith("web_");
}
