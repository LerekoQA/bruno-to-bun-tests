import { createHash } from "node:crypto";

import ky, { isHTTPError, type KyInstance } from "ky";

import {
  type AuraAuthResponse,
  AuraAuthResponseSchema,
  type AuraCallout,
  AuraCreateCalloutResponseSchema,
  AuraGetCalloutResponseSchema,
  type CachedAuraToken,
} from "../models/aura/auraSchemas";
import type { ModelId } from "../models/common/modelId";
import { redis } from "../util/cache";
import { AuraApiError } from "../util/errors";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "AURA-CLIENT" });

const MAX_TOKEN_TTL_SECONDS = 6 * 60 * 60;

const credentialsHash = (clientId: string, clientSecret: string) =>
  createHash("sha256").update(`${clientId}::${clientSecret}`).digest("hex");

export interface AuraClientOptions {
  siteId: ModelId;
  clientId: string;
  clientSecret: string;
  externalRef: string;
  baseUrl: string;
}

/**
 * Per-site Aura panic-api client. Wraps:
 *   - OAuth client-credentials auth (with shared Redis token cache, mirroring
 *     the legacy python implementation so tokens survive across processes)
 *   - Authenticated callout endpoints
 */
export class AuraClient {
  // Per-site in-flight auth promises so concurrent callers on a cold cache
  // share a single OAuth request (e.g. bulk-escalate firing many alerts).
  private static readonly inFlightAuth = new Map<string, Promise<string>>();

  private readonly api: KyInstance;
  private readonly siteId: ModelId;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly externalRef: string;
  private readonly baseUrl: string;
  private readonly authBaseUrl: string;

  constructor(opts: AuraClientOptions) {
    this.siteId = opts.siteId;
    this.clientId = opts.clientId;
    this.clientSecret = opts.clientSecret;
    this.externalRef = opts.externalRef;
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.authBaseUrl = `${this.baseUrl}/panic-api/v2`;

    this.api = ky.create({
      prefix: `${this.baseUrl}/panic-api/v2/`,
      hooks: {
        beforeRequest: [
          async ({ request }) => {
            const token = await this.getToken();
            request.headers.set("Authorization", `Bearer ${token}`);
            request.headers.set("Content-Type", "application/json");
          },
        ],
        beforeError: [
          ({ error }) => {
            if (!isHTTPError(error)) {
              return error;
            }
            const { response } = error;
            return new AuraApiError(
              `AURA ${error.request.method} ${error.request.url} returned ${response.status}`,
              response.status,
              error.data,
            );
          },
        ],
      },
    });
  }

  private cacheKey() {
    return `aura:token:${this.siteId}`;
  }

  private async readCachedToken(): Promise<string | null> {
    try {
      const cachedRaw = await redis.get(this.cacheKey());
      if (!cachedRaw) {
        return null;
      }
      const cached: CachedAuraToken = JSON.parse(cachedRaw);
      const hash = credentialsHash(this.clientId, this.clientSecret);
      if (cached.credentialsHash !== hash || cached.baseUrl !== this.baseUrl) {
        return null;
      }
      return cached.token;
    } catch (err) {
      logger.error(`failed reading cached aura token for site_id ${this.siteId}`, err);
      return null;
    }
  }

  private async writeCachedToken(token: string, expiresIn: number) {
    const ttl = Math.min(expiresIn, MAX_TOKEN_TTL_SECONDS);
    const cached: CachedAuraToken = {
      token,
      credentialsHash: credentialsHash(this.clientId, this.clientSecret),
      baseUrl: this.baseUrl,
    };
    try {
      await redis.send("SET", [this.cacheKey(), JSON.stringify(cached), "EX", String(ttl)]);
    } catch (err) {
      logger.error(`failed caching aura token for site_id ${this.siteId}`, err);
    }
  }

  private async authenticate(): Promise<AuraAuthResponse> {
    // Use a bare ky call so the AuraClient's beforeRequest hook (which would
    // otherwise re-enter getToken()) doesn't apply to the auth call itself.
    return ky
      .post(`${this.authBaseUrl}/oauth/token`, {
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        json: { clientId: this.clientId, clientSecret: this.clientSecret },
        retry: 0,
      })
      .json(AuraAuthResponseSchema);
  }

  private async getToken(): Promise<string> {
    const cached = await this.readCachedToken();

    if (cached) {
      return cached;
    }

    const key = this.cacheKey();
    const inFlight = AuraClient.inFlightAuth.get(key);

    if (inFlight) {
      return inFlight;
    }

    const promise = (async () => {
      logger.debug(`re-authenticating with aura for site_id ${this.siteId}`);
      const auth = await this.authenticate();
      await this.writeCachedToken(auth.accessToken, auth.expiresIn);
      return auth.accessToken;
    })().finally(() => AuraClient.inFlightAuth.delete(key));

    AuraClient.inFlightAuth.set(key, promise);

    return promise;
  }

  async createCallout(): Promise<AuraCallout> {
    const payload = await this.api
      .post(`predefinedLocations/externalRef/${encodeURIComponent(this.externalRef)}/callouts`)
      .json(AuraCreateCalloutResponseSchema);
    logger.debug(`AURA: callout ${payload.callout.id} created for site_id ${this.siteId}`);
    return payload.callout;
  }

  async getCallout(calloutId: number | string): Promise<AuraCallout> {
    const payload = await this.api.get(`callouts/${encodeURIComponent(String(calloutId))}`).json(AuraGetCalloutResponseSchema);
    return payload.callout;
  }
}
