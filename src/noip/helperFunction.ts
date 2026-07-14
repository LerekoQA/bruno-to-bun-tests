import type { ContentfulStatusCode } from "hono/utils/http-status";
import { SchemaValidationError } from "ky";
import { errorTitle } from "../util/errorHelper";
import { ApiError } from "../util/errors";
import { logger } from "../util/logger";
import type { NoIpClient } from "./no_ip_client";

export async function ensureZone(
  client: NoIpClient,
  zone: string,
): Promise<{ ok: true } | { ok: false; status: ContentfulStatusCode; message: string; error: string }> {
  try {
    await client.getZone(zone);
    return { ok: true };
  } catch (err) {
    if (err instanceof SchemaValidationError) {
      logger.error(`Schema validation error when checking for zone ${zone}:`, err.issues);
      return {
        ok: false,
        status: 502,
        message: `Invalid response from No-IP API when checking for DNS zone: ${err.message}`,
        error: `Schema validation failed: ${err.issues.map(i => i.message).join("; ")}`,
      };
    }
    if (!(err instanceof ApiError) || err.status !== 404) {
      return {
        ok: false,
        status: (err instanceof ApiError ? err.status : 500) as ContentfulStatusCode,
        message: "Failed to fetch DNS zone",
        error: errorTitle(err instanceof Error ? err : undefined),
      };
    }
  }

  // Zone does not exist (404) — attempt to create it
  try {
    await client.createZone({ name: zone });
    logger.info(`Successfully created DNS zone: ${zone}`);
    return { ok: true };
  } catch (err) {
    if (err instanceof ApiError) {
      // Handle the 409 Conflict status
      if (err.status === 409) {
        logger.warn(`Zone ${zone} considered existing per API conflict codes, continuing`);
        return { ok: true };
      }

      // Return other API-related errors
      return {
        ok: false,
        status: err.status as ContentfulStatusCode,
        message: "API error during zone creation",
        error: errorTitle(err),
      };
    }

    // Fallback for non-API errors (e.g., network timeout)
    return {
      ok: false,
      status: 500,
      message: "Unexpected failure creating DNS zone",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
