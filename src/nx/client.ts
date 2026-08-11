import ky from "ky";
import { logger as baseLogger } from "util/logger";
import { z } from "zod";

import { baseUrlEnv } from "@/util/config";

const logger = baseLogger.child({ label: "NX-CLIENT" });

const CDB_TOKEN_PATH = "/cdb/oauth2/token";
// Nx's id for generic third-party integrations — the same client the go
// streaming-server presents on its refresh grants, so tokens minted here are
// usable there.
const CDB_CLIENT_ID = "3rdParty";
const REQUEST_TIMEOUT_MS = 15_000;

// The mint response also carries an access token; we deliberately never parse
const tokenResponseSchema = z.object({ refresh_token: z.string().min(1) });

export function nxCloudBaseUrl(): string {
  return baseUrlEnv("DA_NX_CLOUD_URL", "https://nxvms.com");
}

export type NxMintResult = { ok: true; refreshToken: string } | { ok: false; status: 400 | 502; message: string };

// One-time onboarding exchange: cloud account username/password in, refresh
// token scoped to the given cloud system out. The password and the returned
// access token never leave this function and must never be logged.
export async function mintNxRefreshToken(username: string, password: string, cloudSystemId: string): Promise<NxMintResult> {
  let res: Response;
  try {
    res = await ky.post(nxCloudBaseUrl() + CDB_TOKEN_PATH, {
      json: {
        grant_type: "password",
        response_type: "token",
        client_id: CDB_CLIENT_ID,
        scope: `cloudSystemId=${cloudSystemId}`,
        username,
        password,
      },
      timeout: REQUEST_TIMEOUT_MS,
      retry: 0,
      throwHttpErrors: false,
    });
  } catch (error) {
    logger.error(`Nx Cloud token request failed: ${error}`);
    return { ok: false, status: 502, message: "Nx Cloud is unreachable — try again" };
  }

  // Error bodies carry only an error code, never credentials, so they are safe to log.
  if (res.status === 401 || res.status === 403) {
    logger.warn(`Nx Cloud rejected credentials for system ${cloudSystemId}: ${res.status} ${await res.text()}`);
    return {
      ok: false,
      status: 400,
      message: "Nx Cloud rejected the account credentials — check the username/password and that 2FA is disabled on the account",
    };
  }
  if (!res.ok) {
    logger.error(`Nx Cloud token mint failed for system ${cloudSystemId}: ${res.status} ${await res.text()}`);
    return { ok: false, status: 502, message: `Nx Cloud returned ${res.status} — try again` };
  }

  const parsed = tokenResponseSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) {
    logger.error(`Nx Cloud token response has no refresh_token for system ${cloudSystemId}`);
    return { ok: false, status: 502, message: "Nx Cloud returned an unexpected response" };
  }
  return { ok: true, refreshToken: parsed.data.refresh_token };
}
