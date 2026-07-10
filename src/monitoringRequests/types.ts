import type { MonitoringAcceptBody, MonitoringMessagesBody, MonitoringRejectBody } from "../models/monitoringRequests/schema";

export type MonitoringResponse = { data: unknown; status: number };

export interface MonitoringProvider {
  fetchMessages(params: MonitoringMessagesBody): Promise<MonitoringResponse>;
  acceptRequest(params: MonitoringAcceptBody): Promise<MonitoringResponse>;
  rejectRequest(params: MonitoringRejectBody): Promise<MonitoringResponse>;
}
