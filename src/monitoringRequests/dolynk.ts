import { HTTPError } from "ky";

import { getDolynkLoginForOrg, getDolynkLoginRows } from "../db/queries/dolynkOrgLogin";
import { countEnabledSiteHubs } from "../db/queries/hubs";
import { getSubOrgs } from "../db/queries/org";
import { getSiteOrgId } from "../db/queries/sites";
import { deepApiClient } from "../deepapi/client";
import { DOLYNK_ACTIVATION_STATUS, dolynkClient, encryptDolynkPassword } from "../dolynk/client";
import { syncDolynkCompanyIds } from "../dolynk/companyIds";
import { decryptDolynkSecret } from "../dolynk/secrets";
import type {
  MonitoringAcceptBody,
  MonitoringMessagesBody,
  MonitoringRejectBody,
  MonitoringRequestDevice,
} from "../models/monitoringRequests/schema";
import { logger as baseLogger } from "../util/logger";
import { type DolynkLoginRow, filterPendingDevices, MonitoringFetchError, toMonitoringRequestGroup } from "./dolynkGroups";
import type { MonitoringProvider, MonitoringResponse } from "./types";

const logger = baseLogger.child({ label: "DOLYNK-PROVIDER" });

export class DolynkProvider implements MonitoringProvider {
  private async getUserAccessToken(username: string, password: string): Promise<string> {
    if (!dolynkClient) {
      logger.error("Dolynk client is not configured");
      throw new MonitoringFetchError("Internal server error", 500);
    }

    const { data: saltData } = await dolynkClient.getSalt(username);
    const { salt, random } = saltData?.data ?? {};
    if (!salt || !random) {
      logger.error("Dolynk getSalt returned unexpected payload", { saltData });
      throw new MonitoringFetchError("Failed to authenticate with Dolynk");
    }

    const encryptedPassword = encryptDolynkPassword(password, salt, random);
    const { data: loginData } = await dolynkClient.accountLogin(username, encryptedPassword);
    const token = loginData?.data?.userAccessToken;
    if (!token) {
      logger.error("Dolynk login returned no UserAccessToken", { loginData });
      throw new MonitoringFetchError("Failed to authenticate with Dolynk");
    }

    return token;
  }

  private async loginWithStoredCredentials(credentials: { companyEmail: string | null; password: string | null }): Promise<string> {
    if (!credentials.companyEmail || !credentials.password) {
      throw new MonitoringFetchError("Dolynk credentials not configured for this org", 404);
    }

    let password: string;
    try {
      password = await decryptDolynkSecret(credentials.password);
    } catch (err) {
      logger.error("Failed to decrypt stored Dolynk password", { err });
      throw new MonitoringFetchError("Dolynk credentials could not be decrypted", 500);
    }

    return this.getUserAccessToken(credentials.companyEmail, password);
  }

  private async loginForOrg(orgId: number): Promise<string> {
    const credentials = await getDolynkLoginForOrg(orgId);
    if (!credentials) {
      logger.error("No Dolynk credentials found for org", { orgId });
      throw new MonitoringFetchError("Dolynk credentials not configured for this org", 404);
    }

    return this.loginWithStoredCredentials(credentials);
  }

  private toErrorResponse(err: unknown): MonitoringResponse {
    if (err instanceof MonitoringFetchError) {
      return { data: { errorMessage: err.message }, status: err.status };
    }
    throw err;
  }

  private async fetchPendingDevices(row: DolynkLoginRow): Promise<MonitoringRequestDevice[]> {
    const token = await this.loginWithStoredCredentials(row);
    if (!dolynkClient) {
      throw new MonitoringFetchError("Internal server error", 500);
    }

    // TODO: handle pagination
    const { data: resData, ok } = await dolynkClient.getDeviceList(token);
    if (!ok) {
      logger.error("Dolynk getDeviceList failed", { orgId: row.orgId, resData });
      throw new MonitoringFetchError("Failed to fetch device list from Dolynk");
    }

    return filterPendingDevices(resData.data);
  }

  async fetchMessages(params: MonitoringMessagesBody): Promise<MonitoringResponse> {
    if (!dolynkClient) {
      logger.error("Dolynk client is not configured");
      return { data: { errorMessage: "Internal server error" }, status: 500 };
    }

    // Best-effort backfill: registration doesn't return companyId, so catch up on each poll.
    await syncDolynkCompanyIds().catch(err => logger.error("Failed to sync Dolynk company IDs", { err }));

    const rows = await getDolynkLoginRows(params.orgId, params.includeSubOrgs);
    const groups = await Promise.all(
      rows.map(row =>
        this.fetchPendingDevices(row).then(
          devices => toMonitoringRequestGroup(row, { status: "fulfilled", value: devices }),
          reason => {
            logger.error("Failed to fetch Dolynk monitoring requests for org", { orgId: row.orgId, err: reason });
            return toMonitoringRequestGroup(row, { status: "rejected", reason });
          },
        ),
      ),
    );

    return { data: { data: groups }, status: 200 };
  }

  async acceptRequest(params: MonitoringAcceptBody): Promise<MonitoringResponse> {
    if (!deepApiClient || !dolynkClient) {
      logger.error("DeepAPI or Dolynk client is not configured, cannot accept requests");
      return { data: { errorMessage: "Internal server error" }, status: 500 };
    }

    const { orgId: arcOrgId, deviceIds, siteId } = params;

    const siteOrgId = await getSiteOrgId(siteId);
    if (siteOrgId === undefined) {
      return { data: { errorMessage: "Site not found" }, status: 404 };
    }

    if (siteOrgId !== arcOrgId) {
      const subOrgs = await getSubOrgs(arcOrgId, true);
      if (!subOrgs?.find(org => org.id === siteOrgId)) {
        return { data: { errorMessage: "Site does not belong to the specified org" }, status: 400 };
      }
    }

    // DeepAPI's createSensor infers the hub from the site and requires exactly one enabled hub.
    const hubCount = await countEnabledSiteHubs(siteId);
    if (hubCount !== 1) {
      logger.error("Site does not have exactly one enabled hub, cannot accept devices", { orgId: arcOrgId, siteId, hubCount });
      const errorMessage =
        hubCount === 0
          ? "Site has no enabled hub; a hub must be assigned before devices can be accepted"
          : `Site has ${hubCount} enabled hubs; exactly one is required to accept devices onto it`;
      return { data: { errorMessage }, status: 400 };
    }

    let token: string;
    try {
      token = await this.loginForOrg(arcOrgId);
    } catch (err) {
      return this.toErrorResponse(err);
    }

    const created: string[] = [];
    const failures: { deviceId: string; msg: string }[] = [];
    for (const deviceId of deviceIds) {
      try {
        await deepApiClient.createSensor({
          siteId,
          // site_id suffix keeps the tag unique when the same device is accepted onto multiple sites.
          // Note the other sensor must be disabled.
          tag: `dolynk:${deviceId}:${siteId}`,
          humanName: deviceId,
        });
        logger.debug("DeepAPI createSensor succeeded", { deviceId, siteId });
        created.push(deviceId);
      } catch (err) {
        logger.error("DeepAPI createSensor failed", { deviceId, siteId, err });
        const msg = err instanceof HTTPError && typeof err.data?.msg === "string" ? err.data.msg : "Failed to create sensor";
        failures.push({ deviceId, msg });
      }
    }

    if (created.length > 0) {
      const { data: activationData, ok } = await dolynkClient.setActivationStatus(token, created, DOLYNK_ACTIVATION_STATUS.ACTIVE);
      if (!ok || !activationData.success) {
        logger.error("Dolynk setActivationStatus failed", { created, activationData });
        failures.push(...created.map(deviceId => ({ deviceId, msg: activationData.msg ?? "Failed to activate device on Dolynk" })));
      }
    }

    const accepted = created.filter(deviceId => !failures.some(f => f.deviceId === deviceId));

    if (accepted.length > 0) {
      // ponytail: subscribe failure is logged, not fatal — devices are already activated.
      const { data: subscribeData, ok } = await dolynkClient.batchDeviceSubscribe(accepted, ["videoMotion"]);
      if (!ok || !subscribeData.success) {
        logger.error("Dolynk batchDeviceSubscribe failed", { accepted, subscribeData });
      }
    }

    if (failures.length > 0) {
      return { data: { errorMessage: "Failed to accept some devices", accepted, failures }, status: 502 };
    }

    return { data: { message: "Devices accepted and activated", accepted }, status: 200 };
  }

  async rejectRequest(params: MonitoringRejectBody): Promise<MonitoringResponse> {
    if (!dolynkClient) {
      logger.error("Dolynk client is not configured");
      return { data: { errorMessage: "Internal server error" }, status: 500 };
    }

    const { orgId, deviceIds } = params;

    let token: string;
    try {
      token = await this.loginForOrg(orgId);
    } catch (err) {
      return this.toErrorResponse(err);
    }

    const { data, ok } = await dolynkClient.setActivationStatus(token, deviceIds, DOLYNK_ACTIVATION_STATUS.REFUSED);
    if (!ok || !data.success) {
      logger.error("Dolynk setActivationStatus (refuse) failed", { orgId, deviceIds, data });
      return { data: { errorMessage: data.msg ?? "Failed to reject devices on Dolynk" }, status: 502 };
    }

    return { data: {}, status: 200 };
  }
}

export const dolynkProvider: MonitoringProvider | null = dolynkClient ? new DolynkProvider() : null;
