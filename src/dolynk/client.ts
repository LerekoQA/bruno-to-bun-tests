import { randomUUID } from "node:crypto";

import ky, { type KyInstance, type Options } from "ky";

import { logger as baseLogger } from "../util/logger";
import { makeSign } from "./utils";

export { encryptDolynkPassword, rsaEncryptDolynkPassword } from "./utils";

const logger = baseLogger.child({ label: "DOLYNK-CLIENT" });

export const DOLYNK_ACTIVATION_STATUS = {
  PENDING: 0,
  ACTIVE: 1,
  REFUSED: 2,
} as const;

export type DolynkDevice = { deviceId: string; deviceName?: string; activationStatus: number };

export type DolynkCompany = { companyId: string; companyName: string; accountEmail: string; userName: string };

type DolynkResponse<T> = { data: T; status: number; ok: boolean };

async function parseResponse<T>(res: Response): Promise<DolynkResponse<T>> {
  const data = (await res.json()) as T;
  return { data, status: res.status, ok: res.ok };
}

export class DolynkClient {
  private readonly baseUrl: string;
  private readonly accessKey: string;
  private readonly secretAccessKey: string;
  private readonly productId: string;
  private readonly api: KyInstance;
  private tokenPromise: Promise<string> | null = null;

  constructor(baseUrl: string, accessKey: string, secretAccessKey: string, productId: string) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.accessKey = accessKey;
    this.secretAccessKey = secretAccessKey;
    this.productId = productId;

    this.api = ky.create({
      prefix: `${this.baseUrl}/open-api`,
      throwHttpErrors: false,
      retry: 0,
      hooks: {
        beforeRequest: [
          async state => {
            const ts = Date.now().toString();
            const nonce = randomUUID();
            let sign: string;

            if (state.options?.context?.skipAccessToken) {
              sign = makeSign(this.secretAccessKey, this.accessKey, ts, nonce);
            } else {
              const token = await this.getAppAccessToken();
              const userAccessToken = state.request.headers.get("UserAccessToken");
              sign = userAccessToken
                ? makeSign(this.secretAccessKey, this.accessKey, token, userAccessToken, ts, nonce)
                : makeSign(this.secretAccessKey, this.accessKey, token, ts, nonce);
              state.request.headers.set("AppAccessToken", token);
            }

            state.request.headers.set("Version", "v1");
            state.request.headers.set("AccessKey", this.accessKey);
            state.request.headers.set("ProductID", this.productId);
            state.request.headers.set("Timestamp", ts);
            state.request.headers.set("Nonce", nonce);
            state.request.headers.set("Sign", sign);
            state.request.headers.set("Sign-Type", "simple");
          },
        ],
      },
    });
  }

  private async fetchAppAccessToken(): Promise<string> {
    const response = await this.api
      .post("api-base/auth/getAppAccessToken", { context: { skipAccessToken: true } })
      .json<{ data?: { appAccessToken?: string } }>();

    const token = response?.data?.appAccessToken;
    if (!token) {
      throw new Error(`Failed to fetch Dolynk token: ${JSON.stringify(response)}`);
    }

    logger.info("AppAccessToken fetched");
    return token;
  }

  // Deduplicates concurrent token fetches; clears on failure so the next call retries.
  private async getAppAccessToken(): Promise<string> {
    if (!this.tokenPromise) {
      this.tokenPromise = this.fetchAppAccessToken();
    }
    try {
      return await this.tokenPromise;
    } catch (err) {
      this.tokenPromise = null;
      throw err;
    }
  }

  // On network/parse failure returns ok:false with a { success, msg } body cast to T —
  // every caller checks `!ok || !data.success` before trusting fields, so the cast is safe.
  private async post<T>(url: string, options?: Options): Promise<DolynkResponse<T>> {
    try {
      const res = await this.api.post(url, options);
      return await parseResponse<T>(res);
    } catch (err) {
      logger.error(`Dolynk request failed: ${url}`, { err });
      return { data: { success: false, msg: "Dolynk request failed" } as T, status: 0, ok: false };
    }
  }

  async getSalt(email: string) {
    return this.post<{ data?: { salt?: string; random?: string } }>("api-converter/user/getSalt", {
      json: { accountEmail: email.toLowerCase(), saltType: "2" },
    });
  }

  async accountLogin(email: string, encryptedPassword: string) {
    return this.post<{ data?: { userAccessToken?: string } }>("api-converter/user/login", {
      json: { accountEmail: email.toLowerCase(), password: encryptedPassword },
    });
  }

  async setActivationStatus(userAccessToken: string, deviceIds: string[], activationStatus: number) {
    return this.post<{ success?: boolean; msg?: string }>("api-converter/device/setActivationStatus", {
      json: { deviceIds, activationStatus },
      headers: { UserAccessToken: userAccessToken },
    });
  }

  async getDeviceList(userAccessToken: string) {
    return this.post<{ data?: DolynkDevice[] }>("api-converter/device/getDeviceList", {
      json: { deviceTypes: [1] },
      headers: { UserAccessToken: userAccessToken },
    });
  }

  async getPublicKey() {
    return this.post<{ code: string; success: boolean; data: { publicKey?: string } | null; msg: string }>(
      "api-converter/user/getPublicKey",
    );
  }

  async getCompanyList() {
    return this.post<{
      code: string;
      success: boolean;
      data: { result?: DolynkCompany[] } | null;
      msg: string;
    }>("api-converter/message/getCompanyList");
  }

  async batchDeviceSubscribe(deviceIds: string[], messageTypeCodes: string[]) {
    return this.post<{ code: string; success: boolean; data: null; msg: string }>("api-converter/message/batchDeviceSubscribe", {
      json: { deviceIds, messageTypeCodes },
    });
  }

  async getEmailCode(email: string) {
    return this.post<{ code: string; success: boolean; data: null; msg: string }>("api-converter/user/getEmailCode", {
      json: { accountEmail: email.toLowerCase(), handleType: "1", languageCode: "en-US" },
    });
  }

  async getAreaInfo(payload: { type: "1" } | { type: "2"; countryCode: string } | { type: "3"; countryCode: string; stateCode: string }) {
    return this.post<{ code: string; success: boolean; data: unknown[]; msg: string }>("api-converter/user/v2/getAreaInfo", {
      json: payload,
    });
  }

  async registerArc(payload: {
    companyName: string;
    accountEmail: string;
    username: string;
    password: string;
    msgCode: string;
    companyAddress: string;
    countryCode: string;
    stateCode: string;
    cityCode: string;
    languageCode: string;
    businessCoverageAreas: { countryCodeBiz: string; stateCodeBiz: string; cityCodeBiz: string }[];
  }) {
    return this.post<{ code: string; success: boolean; data: { companyId?: string } | null; msg: string }>("api-converter/user/register", {
      json: payload,
    });
  }
}

function createDolynkClient(): DolynkClient | null {
  const baseUrl = process.env.DA_DOLYNK_BASE_URL;
  const accessKey = process.env.DA_DOLYNK_ACCESS_KEY;
  const secretAccessKey = process.env.DA_DOLYNK_SECRET_ACCESS_KEY;
  const productId = process.env.DA_DOLYNK_PRODUCT_ID;

  if (!baseUrl || !accessKey || !secretAccessKey || !productId) {
    const missing = [
      !baseUrl && "DA_DOLYNK_BASE_URL",
      !accessKey && "DA_DOLYNK_ACCESS_KEY",
      !secretAccessKey && "DA_DOLYNK_SECRET_ACCESS_KEY",
      !productId && "DA_DOLYNK_PRODUCT_ID",
    ]
      .filter(Boolean)
      .join(", ");
    logger.error(`Dolynk client is not configured: ${missing} is not set`);
    return null;
  }

  return new DolynkClient(baseUrl, accessKey, secretAccessKey, productId);
}

export const dolynkClient = createDolynkClient();
