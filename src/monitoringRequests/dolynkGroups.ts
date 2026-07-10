import { DOLYNK_ACTIVATION_STATUS, type DolynkDevice } from "../dolynk/client";
import type { MonitoringRequestDevice, MonitoringRequestGroup } from "../models/monitoringRequests/schema";

// Error with a user-facing message, mapped to a MonitoringResponse (accept/reject) or a group errorMessage (messages).
export class MonitoringFetchError extends Error {
  constructor(
    message: string,
    readonly status: number = 502,
  ) {
    super(message);
  }
}

export type DolynkLoginRow = { orgId: number; orgName: string; companyEmail: string | null; password: string | null };

export function filterPendingDevices(devices: DolynkDevice[] | undefined): MonitoringRequestDevice[] {
  return (devices ?? [])
    .filter(device => device.activationStatus === DOLYNK_ACTIVATION_STATUS.PENDING)
    .map(({ deviceId, deviceName, activationStatus }) => ({ deviceId, deviceName, activationStatus }));
}

export function toMonitoringRequestGroup(
  row: Omit<DolynkLoginRow, "password">,
  result: PromiseSettledResult<MonitoringRequestDevice[]>,
): MonitoringRequestGroup {
  const group = {
    orgId: row.orgId,
    orgName: row.orgName,
    companyEmail: row.companyEmail ?? undefined,
  };
  if (result.status === "fulfilled") {
    return { ...group, devices: result.value, errorMessage: null };
  }
  const errorMessage =
    result.reason instanceof MonitoringFetchError ? result.reason.message : "Failed to fetch monitoring requests from Dolynk";
  return { ...group, devices: [], errorMessage };
}
