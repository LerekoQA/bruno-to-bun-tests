import ky, { type KyInstance } from "ky";

import { baseUrlEnv } from "../util/config";
import { afterResponse, beforeRequest } from "../util/hook";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "INTERNAL-API-CLIENT" });

export class InternalApiClient {
  private readonly api: KyInstance;

  constructor(baseUrl: string, apiKey: string) {
    this.api = ky.create({
      prefix: baseUrl,
      headers: { "x-api-key": apiKey },
      throwHttpErrors: false,
      retry: 0,
      hooks: {
        beforeRequest: [beforeRequest()],
        afterResponse: [afterResponse()],
      },
    });
  }

  // rtsp/login-check has no brand field — it is an RTSP DESCRIBE, not an HTTP login.
  cameraLogin(payload: { ip: string; username: string; password: string; path?: string; port?: number; brand?: string }) {
    return this.api.post("rtsp/login-check", { json: payload });
  }

  createHub(payload: HubPayload) {
    return this.api.post("hub", { json: payload });
  }

  updateHub(payload: HubPayload) {
    return this.api.put("hub", { json: payload });
  }

  getHub(hubIdStr: string, siteId: number) {
    return this.api.get("hub", { searchParams: { hubIdStr, siteId } });
  }

  deleteHub(hubIdStr: string, siteId: number) {
    return this.api.delete("hub", { searchParams: { hubIdStr, siteId } });
  }
}

type HubPayload = { orgId: number; siteId: number; hubIdStr: string; location: string };

export function getInternalApiClient(): InternalApiClient | null {
  const baseUrl = baseUrlEnv("DA_INTERNAL_API_URL", "");
  const apiKey = process.env.DA_INTERNAL_API_KEY;
  if (!baseUrl || !apiKey) {
    logger.error(`Internal API client is not configured: ${!baseUrl ? "DA_INTERNAL_API_URL" : "DA_INTERNAL_API_KEY"} is not set`);
    return null;
  }
  return new InternalApiClient(baseUrl, apiKey);
}
