import { z } from "zod";

export enum Theme {
  Dark = "dark",
  Light = "light",
  System = "system",
}

export enum NotificationSound {
  On = "on",
  Off = "off",
  EscalatedOnly = "escalated_only",
}

export enum ViewMode {
  List = "list",
  Grid = "grid",
}

export enum GroupBy {
  Site = "site",
  Sensor = "sensor",
  Status = "status",
  Org = "org",
  AlertType = "alert_type",
  ClassLabel = "class_label",
  None = "none",
}

export enum OrderBy {
  Time = "time",
  Probability = "probability",
  Status = "status",
}

export enum OrderDirection {
  Asc = "asc",
  Desc = "desc",
}

export enum VisibleProperty {
  Timestamp = "timestamp",
  SensorName = "sensor_name",
  SiteName = "site_name",
  ClassLabel = "class_label",
  OrgName = "org_name",
  Probability = "probability",
  Status = "status",
  AlertType = "alert_type",
  Thumbnail = "thumbnail",
}

export const DisplayOptionsSchema = z.object({
  groupBy: z.enum(GroupBy),
  secondaryGroupBy: z.enum(GroupBy).optional(),
  orderBy: z.enum(OrderBy),
  orderDirection: z.enum(OrderDirection),
  secondaryOrderBy: z.enum(OrderBy).optional(),
  secondaryOrderDirection: z.enum(OrderDirection).optional(),
  showEmptyGroups: z.boolean(),
  visibleProperties: z.array(z.enum(VisibleProperty)),
});

export type DisplayOptions = z.infer<typeof DisplayOptionsSchema>;

export const UserPreferencesSchema = z.object({
  theme: z.enum(Theme).catch(Theme.System),
  notificationSound: z.enum(NotificationSound).catch(NotificationSound.On),
  defaultViewMode: z.enum(ViewMode).catch(ViewMode.List),
  displayOptions: DisplayOptionsSchema.catch({
    groupBy: GroupBy.Status,
    secondaryGroupBy: GroupBy.Site,
    orderBy: OrderBy.Time,
    orderDirection: OrderDirection.Desc,
    showEmptyGroups: false,
    visibleProperties: [VisibleProperty.Timestamp, VisibleProperty.SensorName, VisibleProperty.ClassLabel],
  }),
});

export type UserPreferences = z.infer<typeof UserPreferencesSchema>;
