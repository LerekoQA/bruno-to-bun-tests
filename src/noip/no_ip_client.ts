import ky, { type KyInstance } from "ky";
import z from "zod";

import {
  type CreateDdnsKeyParams,
  type CreateDdnsKeyResult,
  CreateDdnsKeyResultSchema,
  type CreateRRSetParams,
  type CreateZoneParams,
  type DdnsKey,
  DdnsKeySchema,
  type DdnsUpdateParams,
  type DdnsUpdateResult,
  type ListDdnsKeysParams,
  type ListDdnsKeysResult,
  ListDdnsKeysResultSchema,
  type NoIpClientOptions,
  type RRSet,
  RRSetSchema,
  type ZoneDetail,
  ZoneDetailSchema,
} from "../models/noip/noIPScemas";
import { afterResponse, beforeError, beforeRequest } from "../util/hook";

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
        beforeRequest: [beforeRequest()],
        beforeError: [beforeError("No-IP API")],
        afterResponse: [afterResponse()],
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
