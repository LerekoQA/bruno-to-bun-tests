import ky, { type KyInstance } from "ky";

import type { CreateSensorParams } from "../models/deepapi/sensor";
import { beforeRequest } from "../util/hook";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "DEEPAPI-CLIENT" });

export type { CreateSensorParams };

export class DeepAPIClient {
  private readonly api: KyInstance;

  constructor(baseUrl: string, token: string) {
    this.api = ky.create({
      prefix: baseUrl.replace(/\/$/, ""),
      retry: 0,
      headers: { Authorization: `Bearer ${token}` },
      hooks: {
        beforeRequest: [beforeRequest()],
      },
    });
  }

  createSensor(params: CreateSensorParams) {
    return this.api.post("v1.0/manage_sensor", { json: params });
  }
}

function createDeepAPIClient(): DeepAPIClient | null {
  const baseUrl = process.env.DA_DEEPAPI_BASE_URL;
  const token = process.env.DA_DEEPAPI_TOKEN;

  if (!baseUrl || !token) {
    const missing = [!baseUrl && "DA_DEEPAPI_BASE_URL", !token && "DA_DEEPAPI_TOKEN"].filter(Boolean).join(", ");
    logger.error(`DeepAPI client is not configured: ${missing} is not set`);
    return null;
  }

  return new DeepAPIClient(baseUrl, token);
}

export const deepApiClient = createDeepAPIClient();
