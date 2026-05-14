import ky, { isHTTPError, type KyInstance } from "ky";
import {
  CreateDdnsKeyResultSchema,
  DdnsKeySchema,
  ListDdnsKeysResultSchema,
  RRSetSchema,
  ZoneDetailSchema,
  type CreateDdnsKeyParams,
  type CreateDdnsKeyResult,
  type CreateRRSetParams,
  type CreateZoneParams,
  type DdnsKey,
  type DdnsUpdateParams,
  type DdnsUpdateResult,
  type ListDdnsKeysParams,
  type ListDdnsKeysResult,
  type NoIpClientOptions,
  type RRSet,
  type ZoneDetail,
} from "../models/noip/noIPScemas";
import { ApiError, RateLimitError } from "../util/errors";
import { convertCase, toSnakeCase } from "../util/cases";
import z from "zod";

export class NoIpClient {
  private readonly api: KyInstance;
  private readonly ddnsBaseUrl: string;

  constructor(apiKey: string, baseUrl: string, options?: NoIpClientOptions) {
    const cleanBase = baseUrl.replace(/\/$/, "");
    this.ddnsBaseUrl = (options?.ddnsUrl ?? baseUrl).replace(/\/$/, "");

    this.api = ky.create({
      prefix: cleanBase,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      hooks: {
        beforeRequest: [
          async ({ request }) => {
            const url = new URL(request.url);
            const newParams = new URLSearchParams();

            url.searchParams.forEach((value, key) => {
              newParams.set(toSnakeCase(key), value);
            });

            url.search = newParams.toString();

            // Non-JSON requests: just fix the URL
            const contentType = request.headers.get("Content-Type") || "";
            if (!contentType.includes("application/json")) {
              return new Request(url.toString(), {
                method: request.method,
                headers: request.headers,
                body: request.body,
                signal: request.signal,
              });
            }

            const body = await request.text();
            if (!body) {
              return new Request(url.toString(), {
                method: request.method,
                headers: request.headers,
                signal: request.signal,
              });
            }

            const parsed = JSON.parse(body);
            const converted = convertCase(parsed, false);

            return new Request(url.toString(), {
              method: request.method,
              headers: request.headers,
              body: JSON.stringify(converted),
              signal: request.signal,
            });
          },
        ],
        beforeError: [
          async ({ error }) => {
            if (!isHTTPError(error)) {
              return error;
            }
            const { response } = error;
            if (response.status === 429) {
              return new RateLimitError();
            }
            return new ApiError(
              `No-IP API ${error.request.method} ${error.request.url} returned ${response.status}`,
              response.status,
              error.data,
            );
          },
        ],
        afterResponse: [
          async ({ response }) => {
            //Convert JSON response body from snake_case to camelCase
            const contentType = response.headers.get("Content-Type") || "";
            if (!contentType.includes("application/json")) {
              return response;
            }

            const text = await response.clone().text();
            if (!text) {
              return response;
            }

            const parsed = JSON.parse(text);
            const converted = convertCase(parsed, true);

            // Create a new Response with the converted body
            return new Response(JSON.stringify(converted), {
              status: response.status,
              statusText: response.statusText,
              headers: response.headers,
            });
          },
        ],
      },
    });
  }

  // ---- Zones ----

  async createZone(params: CreateZoneParams): Promise<void> {
    await this.api.post("v1/dns/zones", { json: params });
  }

  async getZone(zoneName: string, expand?: ("dns_name_count" | "rdata_count")[]): Promise<ZoneDetail> {
    const searchParams = new URLSearchParams();
    for (const e of expand ?? []) {
      searchParams.append("expand[]", e);
    }
    return this.api.get(`v1/dns/zones/${encodeURIComponent(zoneName)}`, { searchParams }).json(ZoneDetailSchema);
  }

  async deleteZone(zoneName: string): Promise<void> {
    await this.api.delete(`v1/dns/zones/${encodeURIComponent(zoneName)}`);
  }

  // ---- Hostname ----

  async createHostname(zoneName: string, name: string, rrsets: CreateRRSetParams[]): Promise<void> {
    await this.api.post(`v1/dns/records/${encodeURIComponent(zoneName)}`, { json: { name, rrsets } });
  }

  async deleteHostname(zoneName: string, name: string): Promise<void> {
    await this.api.delete(`v1/dns/records/${encodeURIComponent(zoneName)}/${encodeURIComponent(name)}`);
  }

  // ---- RRSets ----

  async createRRSets(zoneName: string, name: string, rrsets: CreateRRSetParams[]): Promise<void> {
    await this.api.post(`v1/dns/records/${encodeURIComponent(zoneName)}/${encodeURIComponent(name)}/rrsets`, { json: rrsets });
  }

  async getRRSet(zoneName: string, name: string, dnsType: string): Promise<RRSet> {
    return await this.api
      .get(`v1/dns/records/${encodeURIComponent(zoneName)}/${encodeURIComponent(name)}/rrsets/${dnsType}`)
      .json(RRSetSchema);
  }

  async listRRSets(zoneName: string, name: string): Promise<RRSet[]> {
    return await this.api
      .get(`v1/dns/records/${encodeURIComponent(zoneName)}/${encodeURIComponent(name)}/rrsets`)
      .json(z.array(RRSetSchema));
  }

  async deleteRRSet(zoneName: string, name: string, dnsType: string): Promise<void> {
    await this.api.delete(`v1/dns/records/${encodeURIComponent(zoneName)}/${encodeURIComponent(name)}/rrsets/${dnsType}`);
  }

  // ---- DDNS keys ----

  async createDdnsKey(params: CreateDdnsKeyParams): Promise<CreateDdnsKeyResult> {
    return this.api.post("v1/account/ddns-keys", { json: params }).json(CreateDdnsKeyResultSchema);
  }

  async listDdnsKeys(params?: ListDdnsKeysParams): Promise<ListDdnsKeysResult> {
    const searchParams = {
      offset: params?.offset ?? undefined,
      limit: params?.limit ?? undefined,
      sortCreatedAt: params?.sortCreatedAt ?? undefined,
      filterDescription: params?.filterDescription ?? undefined,
    };

    return this.api.get("v1/account/ddns-keys", { searchParams }).json(ListDdnsKeysResultSchema);
  }

  async getDdnsKey(username: string): Promise<DdnsKey> {
    return this.api.get(`v1/account/ddns-keys/${encodeURIComponent(username)}`).json(DdnsKeySchema);
  }

  async deleteDdnsKey(username: string): Promise<void> {
    await this.api.delete(`v1/account/ddns-keys/${encodeURIComponent(username)}`);
  }

  // ---- DDNS update (/nic/update — Basic auth, text/plain response) ----

  async ddnsUpdate(params: DdnsUpdateParams): Promise<DdnsUpdateResult[]> {
    const hostnames = Array.isArray(params.hostname) ? params.hostname.join(",") : params.hostname;

    const searchParams = {
      hostname: hostnames,
      offset: params.myip,
      myipv6: params?.myipv6 ?? undefined,
      offline: params?.offline ?? undefined,
    };

    const credentials = btoa(`${params.ddnsUsername}:${params.ddnsPassword}`);
    const text = await ky
      .get(`${this.ddnsBaseUrl}/nic/update`, {
        headers: {
          Authorization: `Basic ${credentials}`,
          "User-Agent": params.userAgent,
        },
        searchParams,
        retry: 0,
      })
      .text();

    return text
      .trim()
      .split("\n")
      .map(line => {
        const parts = line.trim().split(" ");
        return { token: parts[0] ?? "", ip: parts[1], raw: line };
      });
  }
}
