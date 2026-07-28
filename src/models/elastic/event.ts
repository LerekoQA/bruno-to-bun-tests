import { z } from "zod";

import { zEpochDate } from "@/util/zodHelpers";

import { ModelIdSchema } from "../common/modelId";
import { EventMediaSchema } from "../events/media";
import { AlertListItemSchema } from "./alert";

export enum EventType {
  All = "all",
  Filtered = "filtered",
  Alerted = "alerted",
  Flagged = "flagged",
  Silenced = "silenced",
  Unsilenced = "unsilenced",
  Escalated = "escalated",
}

export enum ReviewStatus {
  Unreviewed = "unreviewed",
  Escalated = "escalated",
  // Transient bulk-escalation action, never persisted (stored as "escalated"; mirrors python_monorepo).
  EscalateAll = "escalate_all",
  Resolved = "resolved",
  Done = "done",
  BulkDone = "bulk_done",
}

export const EventTypeEnum = z.enum(Object.values(EventType));

export const DeepAlertEventSchema = z.object({
  trackId: z.string(), // Track ID is the unique identifier that we can use to group events, inferences and alerts
  alert: z.boolean().default(false),
  alerts: z.array(AlertListItemSchema).optional(),
  created: zEpochDate,
  nativeDepth: z.number().int(),
  nativeHeight: z.number().int(),
  nativeWidth: z.number().int(),
  orgId: ModelIdSchema,
  orgTree: z
    .array(z.number().int().nullable())
    .transform(arr => arr.filter((id): id is number => id !== null))
    .default([]),
  sensorEvent: zEpochDate,
  sensorHumanName: z.string(),
  sensorId: ModelIdSchema,
  sensorIdStr: z.string(),
  siteId: ModelIdSchema,
  siteName: z.string(),
  // Optional fields
  alertConfigTypesAlerted: z.array(z.string()).optional(),
});

export const EventListItemSchema = DeepAlertEventSchema.pick({
  trackId: true,
  alert: true,
  alerts: true,
  siteId: true,
  orgId: true,
  siteName: true,
  sensorId: true,
  sensorIdStr: true,
  sensorHumanName: true,
  sensorEvent: true,
  created: true,
}).extend({
  // UUIDv7 id, present only when the list is served from Timescale; the frontend
  // uses its presence to route the detail view by id instead of trackId.
  id: z.string().optional(),
  // Org display name (Timescale path only); absent when served from Elasticsearch.
  orgName: z.string().optional(),
  // Opt-in media expansion (Timescale path only, `?includeMedia=true`) for the activity-images dialog.
  media: EventMediaSchema.optional(),
});

export type EventListItem = z.infer<typeof EventListItemSchema>;

const SearchAfterPointSchema = z.object({ created: z.number(), trackId: z.string() });

export const EventCursorSchema = z.object({
  created: z.number().optional(), // events (all/filtered/alerted): search_after timestamp
  trackId: z.string().optional(), // events: search_after track id
  offset: z.number().optional(), // silenced/unsilenced: offset into collapsed results
  alertsAfter: SearchAfterPointSchema.optional(), // flagged: per-index search_after for alerts
  inferencesAfter: SearchAfterPointSchema.optional(), // flagged: per-index search_after for inferences
});
