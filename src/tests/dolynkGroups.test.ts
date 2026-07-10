import { describe, expect, test } from "bun:test";

import { filterPendingDevices, MonitoringFetchError, toMonitoringRequestGroup } from "../monitoringRequests/dolynkGroups";

const row = { orgId: 11, orgName: "Client A", companyEmail: "client-a@arc.example" };

describe("filterPendingDevices", () => {
  test("keeps only pending devices and strips unknown fields", () => {
    const devices = [
      { deviceId: "dev-1", deviceName: "Entrance", activationStatus: 0, extra: "dropped" },
      { deviceId: "dev-2", activationStatus: 1 },
      { deviceId: "dev-3", activationStatus: 2 },
      { deviceId: "dev-4", activationStatus: 0 },
    ];
    expect(filterPendingDevices(devices)).toEqual([
      { deviceId: "dev-1", deviceName: "Entrance", activationStatus: 0 },
      { deviceId: "dev-4", deviceName: undefined, activationStatus: 0 },
    ]);
  });

  test("returns empty list when device list is missing", () => {
    expect(filterPendingDevices(undefined)).toEqual([]);
  });
});

describe("toMonitoringRequestGroup", () => {
  test("maps a fulfilled result to a group with devices and no error", () => {
    const devices = [{ deviceId: "dev-1", deviceName: "Entrance", activationStatus: 0 }];
    expect(toMonitoringRequestGroup(row, { status: "fulfilled", value: devices })).toEqual({
      orgId: 11,
      orgName: "Client A",
      companyEmail: "client-a@arc.example",
      devices,
      errorMessage: null,
    });
  });

  test("maps a MonitoringFetchError rejection to its user-facing message", () => {
    const result = toMonitoringRequestGroup(row, {
      status: "rejected",
      reason: new MonitoringFetchError("Failed to authenticate with Dolynk"),
    });
    expect(result.devices).toEqual([]);
    expect(result.errorMessage).toBe("Failed to authenticate with Dolynk");
  });

  test("maps an unexpected rejection to a generic message", () => {
    const result = toMonitoringRequestGroup(row, { status: "rejected", reason: new Error("ECONNRESET internal detail") });
    expect(result.devices).toEqual([]);
    expect(result.errorMessage).toBe("Failed to fetch monitoring requests from Dolynk");
  });

  test("omits companyEmail when the login row has none", () => {
    const result = toMonitoringRequestGroup({ ...row, companyEmail: null }, { status: "fulfilled", value: [] });
    expect(result.companyEmail).toBeUndefined();
  });
});
