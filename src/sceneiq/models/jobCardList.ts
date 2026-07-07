import { z } from "zod";

import { zQueryId } from "../../util/zodHelpers";

export enum JobCardStatus {
  Active = "active",
  Replaced = "replaced",
  Paused = "paused",
  Done = "done",
  Rejected = "rejected",
}

export enum JobCardPriority {
  High = "high",
  Medium = "medium",
  Low = "low",
}

export enum LocationLevel {
  Org = "org",
  Group = "group",
  Site = "site",
  Sensor = "sensor",
}

export enum ZoneType {
  Include = "include",
  Exclude = "exclude",
}

export enum ZoneCategory {
  Alert = "alert",
  Exclusion = "exclusion",
}

// polygonNodes are pixels in a 512x512 reference frame (imageWidth/imageHeight).
export const ZoneSchema = z.object({
  id: z.string(),
  zoneType: z.enum(ZoneType),
  category: z.enum(ZoneCategory),
  label: z.string(),
  polygonNodes: z.array(z.object({ x: z.number(), y: z.number() })),
});

export const LocationNodeSchema = z.object({
  label: z.string(),
  level: z.enum(LocationLevel),
});

export const AuditEntrySchema = z.object({
  timestamp: z.iso.datetime(),
  actor: z.object({ name: z.string(), email: z.email().nullable() }),
  action: z.string(),
  note: z.string().nullable(),
});

export const JobCardSchema = z.object({
  id: z.string(),
  siteId: z.string().nullable(),
  sensorId: z.string().nullable(),
  title: z.string().nullable(), // pending source table
  cardType: z.string(),
  status: z.enum(JobCardStatus),
  priority: z.enum(JobCardPriority).nullish(), // placeholder derivation; null until tuned
  createdAt: z.iso.datetime(),
  location: z.array(LocationNodeSchema),
  sop: z.string().nullable(), // from alert_end_point.meta, same source as GET /vms/sensors/:id/sop
  description: z.string().nullable(), // pending source table
  imageUrl: z.string().nullable(),
  imageWidth: z.number().int(),
  imageHeight: z.number().int(),
  editable: z.boolean(),
  zones: z.array(ZoneSchema),
  auditTrail: z.array(AuditEntrySchema),
});

export type JobCard = z.infer<typeof JobCardSchema>;

export const JobCardListQuerySchema = z.object({
  orgId: zQueryId,
  mock: z.stringbool().optional(),
});

// Mock-data default, symmetric with the GUI's PUBLIC_MOCK_SCENE_IQ_DATA.
export const SCENEIQ_MOCK_DEFAULT = z.stringbool().default(false).parse(process.env.DA_SCENEIQ_MOCK_DATA);
