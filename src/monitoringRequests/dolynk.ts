import { eq } from "drizzle-orm";
import { HTTPError } from "ky";
import { db } from "../db";
import { getSubOrgs } from "../db/queries/org";
import { dolynkOrgLogin } from "../db/schemas/dolynkOrgLogin";
import { sites } from "../db/schemas/sites";
import { deepApiClient } from "../deepapi/client";
import { dolynkClient, encryptDolynkPassword } from "../dolynk/client";
import type { MonitoringAcceptBody, MonitoringMessagesBody } from "../models/monitoringRequests/schema";
import { logger as baseLogger } from "../util/logger";
import type { MonitoringProvider, MonitoringResponse } from "./types";

const logger = baseLogger.child({ label: "DOLYNK-PROVIDER" });

export class DolynkProvider implements MonitoringProvider {
  private async getUserAccessToken(username: string, password: string): Promise<{ token: string } | MonitoringResponse> {
    if (!dolynkClient) {
      logger.error("Dolynk client is not configured");
      return { data: { errorMessage: "Internal server error" }, status: 500 };
    }

    const { data: saltData } = await dolynkClient.getSalt(username);
    const { salt, random } = saltData?.data ?? {};
    if (!salt || !random) {
      logger.error("Dolynk getSalt returned unexpected payload", { saltData });
      return { data: { errorMessage: "Failed to authenticate with Dolynk" }, status: 502 };
    }

    const encryptedPassword = encryptDolynkPassword(password, salt, random);
    const { data: loginData } = await dolynkClient.accountLogin(username, encryptedPassword);
    const token = loginData?.data?.userAccessToken;
    if (!token) {
      logger.error("Dolynk login returned no UserAccessToken", { loginData });
      return { data: { errorMessage: "Failed to authenticate with Dolynk" }, status: 502 };
    }

    return { token };
  }

  private async loginForOrg(orgId: number): Promise<{ token: string } | MonitoringResponse> {
    const [credentials] = await db.select().from(dolynkOrgLogin).where(eq(dolynkOrgLogin.orgId, orgId));
    if (!credentials?.companyEmail || !credentials.password) {
      logger.error("No Dolynk credentials found for org", { orgId });
      return { data: { errorMessage: "Dolynk credentials not configured for this org" }, status: 404 };
    }

    return this.getUserAccessToken(credentials.companyEmail, credentials.password);
  }

  async fetchMessages(params: MonitoringMessagesBody): Promise<MonitoringResponse> {
    if (!dolynkClient) {
      logger.error("Dolynk client is not configured");
      return { data: { errorMessage: "Internal server error" }, status: 500 };
    }

    const loginResult = await this.loginForOrg(params.orgId);
    if ("status" in loginResult) {
      return loginResult;
    }

    // TODO: handle pagination
    const { data: resData, status } = await dolynkClient.getDeviceList(loginResult.token);
    const pending = (resData.data ?? []).filter(d => d.activationStatus === 0);
    return { data: { ...resData, data: pending }, status };
  }

  async acceptRequest(params: MonitoringAcceptBody): Promise<MonitoringResponse> {
    if (!deepApiClient || !dolynkClient) {
      logger.error("DeepAPI or Dolynk client is not configured, cannot accept requests");
      return { data: { errorMessage: "Internal server error" }, status: 500 };
    }

    const { orgId, deviceIds, siteId } = params;

    const [site] = await db.select({ orgId: sites.orgId }).from(sites).where(eq(sites.id, siteId));
    if (!site) {
      return { data: { errorMessage: "Site not found" }, status: 404 };
    }

    if (site.orgId !== orgId) {
      const subOrgs = await getSubOrgs(orgId, true);
      if (!subOrgs?.find(org => org.id === site.orgId)) {
        return { data: { errorMessage: "Site does not belong to the specified org" }, status: 400 };
      }
    }

    const loginResult = await this.loginForOrg(orgId);
    if ("status" in loginResult) {
      return loginResult;
    }

    const created: string[] = [];
    const failures: { deviceId: string; msg: string }[] = [];
    for (const deviceId of deviceIds) {
      try {
        await deepApiClient.createSensor({
          siteId,
          tag: `dolynk:${deviceId}`,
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
      const { data: activationData, ok } = await dolynkClient.setActivationStatus(loginResult.token, created, 1);
      if (!ok || !activationData.success) {
        logger.error("Dolynk setActivationStatus failed", { created, activationData });
        failures.push(...created.map(deviceId => ({ deviceId, msg: activationData.msg ?? "Failed to activate device on Dolynk" })));
      }
    }

    const accepted = created.filter(deviceId => !failures.some(f => f.deviceId === deviceId));
    if (failures.length > 0) {
      return { data: { errorMessage: "Failed to accept some devices", accepted, failures }, status: 502 };
    }

    return { data: { message: "Devices accepted and activated", accepted }, status: 200 };
  }
}

export const dolynkProvider: MonitoringProvider | null = dolynkClient ? new DolynkProvider() : null;
