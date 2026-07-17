import { z } from "@hono/zod-openapi";

import { ModelIdSchema } from "../common/modelId";
import { VmsAlertSchema } from "../vms/alert.model";
import { TopicSchema } from "./topic.model";

export enum ClientEventType {
  PresenceUpdate = "presence:update",
  PresenceLeave = "presence:leave",
  Auth = "auth",
}

export enum ServerEventType {
  Connected = "connected",
  PresenceUpdate = "presence:update",
  PresenceLeave = "presence:leave",
  Alert = "alert",
  SiteMute = "site:mute",
  SiteAutoEscalate = "site:auto-escalate",
  SensorMute = "sensor:mute",
}

const UserContextStateSchema = z.object({
  userId: ModelIdSchema,
  tabId: z.string().min(1),
  latestSiteId: ModelIdSchema.optional(),
  orgIds: z.array(ModelIdSchema),
  // Runtime-only handle for the access-token-expiry watchdog (see realtime/utils armAuthExpiry); never serialized.
  authExpiryTimer: z.custom<ReturnType<typeof setTimeout>>().optional(),
});

export type UserContextState = z.infer<typeof UserContextStateSchema>;

export const ClientPresenceUpdateEventSchema = z.object({
  type: z.literal(ClientEventType.PresenceUpdate),
  siteId: ModelIdSchema,
  alertId: z.uuid(),
});

export const ClientPresenceLeaveEventSchema = z.object({
  type: z.literal(ClientEventType.PresenceLeave),
  siteId: ModelIdSchema,
  alertId: z.uuid(),
});

export const AuthEventSchema = z.object({
  type: z.literal(ClientEventType.Auth),
  token: z.jwt(),
});

export const ClientEventSchema = z.discriminatedUnion("type", [
  ClientPresenceLeaveEventSchema,
  ClientPresenceUpdateEventSchema,
  AuthEventSchema,
]);

export const ConnectedEventSchema = z.object({
  type: z.literal(ServerEventType.Connected),
  userId: ModelIdSchema,
  serverTime: z.number(),
  siteCount: z.number().int().nonnegative(),
});

export const BasePresenceEventSchema = z.object({
  topic: TopicSchema,
  userId: ModelIdSchema,
  tabId: z.uuid(),
  alertId: z.uuid().optional(),
});

export const PresenceLeaveEventSchema = BasePresenceEventSchema.extend({
  type: z.literal(ServerEventType.PresenceLeave),
});

export const PresenceUpdateEventSchema = BasePresenceEventSchema.extend({
  type: z.literal(ServerEventType.PresenceUpdate),
});

export const AlertEventSchema = z.object({
  type: z.literal(ServerEventType.Alert),
  alerts: z.array(VmsAlertSchema),
});

export const BaseMuteEventSchema = z.object({
  topic: TopicSchema,
  siteId: ModelIdSchema,
  muted: z.boolean(),
  // epoch ms the mute lifts; present only when muted.
  muteExpiry: z.number().optional(),
  // user who changed the mute state.
  userId: ModelIdSchema,
});

export const SiteAutoEscalateEventSchema = z.object({
  type: z.literal(ServerEventType.SiteAutoEscalate),
  topic: TopicSchema,
  siteId: ModelIdSchema,
  autoEscalated: z.boolean(),
  expiresAt: z.number().optional(),
  userId: ModelIdSchema,
});

export const SiteMuteEventSchema = BaseMuteEventSchema.extend({
  type: z.literal(ServerEventType.SiteMute),
});

export const SensorMuteEventSchema = BaseMuteEventSchema.extend({
  type: z.literal(ServerEventType.SensorMute),
  sensorId: ModelIdSchema,
});

export const ServerEventSchema = z.discriminatedUnion("type", [
  ConnectedEventSchema,
  PresenceUpdateEventSchema,
  PresenceLeaveEventSchema,
  AlertEventSchema,
  SiteMuteEventSchema,
  SensorMuteEventSchema,
  SiteAutoEscalateEventSchema,
]);

export type ServerEventModel = z.infer<typeof ServerEventSchema>;
