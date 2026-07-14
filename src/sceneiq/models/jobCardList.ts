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
  // Already configured on the sensor (via sensor.config), independent of any job card's
  // proposal - shown so the operator has full context alongside the AI's suggestion.
  ExistingExclusion = "existing_exclusion",
}

// polygonNodes are pixels in a 512x512 reference frame (imageWidth/imageHeight).
export const ZoneSchema = z.object({
  id: z.string(),
  zoneType: z.enum(ZoneType),
  category: z.enum(ZoneCategory),
  label: z.string(),
  polygonNodes: z.array(z.object({ x: z.number(), y: z.number() })).min(3),
});

export type Zone = z.infer<typeof ZoneSchema>;

// Same shape as a read-side Zone, but id is optional - new zones the operator draws omit it
// and the backend assigns one on persist; edited/retained zones keep the id they were given.
export const ZoneInputSchema = ZoneSchema.extend({ id: z.string().optional() });

export type ZoneInput = z.infer<typeof ZoneInputSchema>;

export const LocationNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  level: z.enum(LocationLevel),
});

export const RejectReasonSchema = z.enum(["incorrect_assessment", "low_priority", "not_an_issue", "other"]);

export const AuditEntrySchema = z.object({
  timestamp: z.iso.datetime(),
  actor: z.object({ name: z.string(), email: z.email().nullable() }),
  action: z.string(),
  note: z.string().nullable(),
  reasons: z.array(RejectReasonSchema).nullish(), // only present on "rejected" entries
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
  description: z.string().nullable(),
  graph: z.string().nullable(), // health cards only: raw model output JSON, e.g. {"predictions":[{"label","probability"}]}, for FE-side charting
  imageUrl: z.string().nullable(),
  imageWidth: z.number().int(),
  imageHeight: z.number().int(),
  editable: z.boolean(),
  zones: z.array(ZoneSchema),
  auditTrail: z.array(AuditEntrySchema),
});

export type JobCard = z.infer<typeof JobCardSchema>;

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

// "resolve" stays deferred - apply already resolves zone-type cards on its own (see jobCards.ts),
// and resolve's main use case (e.g. camera_health cards) has no design yet. Sending any action
// value other than these three 400s via the discriminated union until resolve is added here.
export const ApplyActionSchema = z.object({
  action: z.literal("apply"),
  zones: z.array(ZoneInputSchema),
  note: z.string().optional(),
});

export const PauseActionSchema = z.object({
  action: z.literal("pause"),
  unpauseAt: z.iso.date().refine(date => new Date(date).getTime() <= Date.now() + THIRTY_DAYS_MS, "unpauseAt must be within 30 days"),
  note: z.string().optional(),
});

export const RejectActionSchema = z.object({
  action: z.literal("reject"),
  reasons: z.array(RejectReasonSchema).min(1),
  note: z.string().optional(),
});

export const JobCardActionRequestSchema = z.discriminatedUnion("action", [ApplyActionSchema, PauseActionSchema, RejectActionSchema]);

export type JobCardActionRequest = z.infer<typeof JobCardActionRequestSchema>;

export const JobCardActionResponseSchema = z.object({
  card: z.object({ id: z.string(), status: z.enum(JobCardStatus), cardType: z.string() }),
  auditEntry: AuditEntrySchema,
});

export type JobCardActionResponse = z.infer<typeof JobCardActionResponseSchema>;

export const JobCardListQuerySchema = z.object({
  orgId: zQueryId,
  mock: z.stringbool().optional(),
});

// Mock-data default, symmetric with the GUI's PUBLIC_MOCK_SCENE_IQ_DATA.
export const SCENEIQ_MOCK_DEFAULT = z.stringbool().default(false).parse(process.env.DA_SCENEIQ_MOCK_DATA);
