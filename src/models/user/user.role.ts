import { z } from "zod";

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

export enum Permissions {
  Read = "read",
  Write = "write",
  Delete = "delete",
  All = "*",
}

export enum Resource {
  User = "user",
  Org = "org",
  Site = "site",
}

type ResourcePermissions = {
  [key in Resource]: Permissions[];
};
type PermissionsMap = {
  [key in UserRole]: ResourcePermissions;
};

// Placeholder RBAC map
export const PermissionsMap: PermissionsMap = {
  [UserRole.UserAdmin]: {
    [Resource.User]: [Permissions.All],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.OrgAdmin]: {
    [Resource.User]: [Permissions.Read, Permissions.Write],
    [Resource.Org]: [Permissions.All],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.SiteAdmin]: {
    [Resource.User]: [Permissions.Read, Permissions.Write],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.All],
  },
  [UserRole.SysAdmin]: {
    [Resource.User]: [Permissions.All],
    [Resource.Org]: [Permissions.All],
    [Resource.Site]: [Permissions.All],
  },
  [UserRole.Support]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.BillingAdmin]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.BillingSysAdmin]: {
    [Resource.User]: [Permissions.All],
    [Resource.Org]: [Permissions.All],
    [Resource.Site]: [Permissions.All],
  },
  [UserRole.Default]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.ChangeTeleBot]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.ClassifierJwt]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.MoveSite]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.WebAlerts]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.WebMuteControls]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.WebAlertHistory]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.WebAlertEscalations]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.WebAlertCameraFilter]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.WebBulkActions]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.WebMuteOneHour]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.Uat]: {
    [Resource.User]: [],
    [Resource.Org]: [],
    [Resource.Site]: [],
  },
  [UserRole.BusinessIntelligence]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read],
    [Resource.Site]: [Permissions.Read],
  },
  [UserRole.BusinessIntelligenceAdmin]: {
    [Resource.User]: [Permissions.Read],
    [Resource.Org]: [Permissions.Read, Permissions.Write],
    [Resource.Site]: [Permissions.Read],
  },
};

export function getResourcePermissions(resource: Resource, roles: UserRole[]) {
  const resourcePermissions: Set<Permissions> = new Set<Permissions>();
  for (const role of roles) {
    const rolePermissions = PermissionsMap[role][resource];
    if (rolePermissions) {
      for (const permission of rolePermissions) {
        if (permission === Permissions.All) {
          return new Set([Permissions.Read, Permissions.Write, Permissions.Delete]);
        }
        resourcePermissions.add(permission);
      }
    }
  }
  return resourcePermissions;
}

export const UserRoleEnum = z.enum(Object.values(UserRole) as [UserRole, ...UserRole[]]);
