import type { MonitoringType } from "../models/monitoringRequests/schema";
import { dolynkProvider } from "./dolynk";
import type { MonitoringProvider } from "./types";

const registry: Record<MonitoringType, MonitoringProvider | null> = {
  dolynk: dolynkProvider,
};

export function getMonitoringProvider(type: MonitoringType): MonitoringProvider | null {
  return registry[type];
}
