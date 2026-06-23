import { z } from "@hono/zod-openapi";
import { ModelIdSchema } from "../common/modelId";
import { TopicSchema } from "./topic.model";
import { VmsAlertSchema } from "../vms/alert.model";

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

export const ServerEventSchema = z.discriminatedUnion("type", [
  ConnectedEventSchema,
  PresenceUpdateEventSchema,
  PresenceLeaveEventSchema,
  AlertEventSchema,
]);

export type ServerEventModel = z.infer<typeof ServerEventSchema>;
