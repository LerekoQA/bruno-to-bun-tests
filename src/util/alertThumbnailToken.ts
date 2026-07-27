import { sign } from "hono/jwt";
import { z } from "zod";

import { logger as baseLogger } from "./logger";
import { ONE_DAY } from "./time";
import { TTLMap } from "./ttlMap";

const logger = baseLogger.child({ label: "ALERT-THUMBNAIL-TOKEN" });

// Schema + resolver are copied verbatim into the production verifier (alerting-gui-v3
// functions/api/v2.0/vms/alerts/thumbnail.ts) — keep them in sync.
export const ThumbnailTokenPayloadSchema = z.object({
  file_path: z.string(),
  va_filename: z.string().optional(),
  s3_bucket: z.string(),
});
export type ThumbnailTokenPayload = z.infer<typeof ThumbnailTokenPayloadSchema>;

// A signed va_filename wins over the unsigned `f`; either way the filename must not be able to
// address anything outside the signed directory (S3/R2 keys are literal, so separators are the risk).
export function resolveThumbnailFilename(payload: ThumbnailTokenPayload, f: string | undefined): string | null {
  const filename = payload.va_filename ?? f;
  return filename && /^[^/\\]+$/.test(filename) && filename !== "." && filename !== ".." ? filename : null;
}

// Cache the HMAC key after first use. hono/jwt's sign() detects a
// pre-imported CryptoKey and skips its per-call importKey round-trip,
// which is a per-alert allocation at high alert volumes.
let keyPromise: Promise<CryptoKey> | undefined;

function getSigningKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    const secret = process.env.DA_INFERENCE_IMAGE_JWT_SECRET;
    if (!secret) {
      throw new Error("DA_INFERENCE_IMAGE_JWT_SECRET is not configured");
    }
    keyPromise = crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  }
  return keyPromise;
}

// Tokens sign the sensor-day directory, not the file, so alerts sharing a directory share one
// cacheable, gzip-friendly token. The cap is a safety valve in case file_path granularity changes.
const MAX_TOKEN_CACHE_ENTRIES = 100_000;
const tokenCache = new TTLMap<string, Promise<string>>();

function getDirectoryToken(filePath: string, s3Bucket: string): Promise<string> {
  const exp = (Math.ceil(Date.now() / 1000 / ONE_DAY) + 1) * ONE_DAY;
  const cacheKey = `${filePath}|${s3Bucket}|${exp}`;
  const cached = tokenCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (tokenCache.size >= MAX_TOKEN_CACHE_ENTRIES) {
    tokenCache.prune();
    if (tokenCache.size >= MAX_TOKEN_CACHE_ENTRIES) {
      logger.warn("Thumbnail token cache hit size cap; clearing", { size: tokenCache.size });
      tokenCache.clear();
    }
  }

  const token = getSigningKey().then(signingKey => sign({ file_path: filePath, s3_bucket: s3Bucket, exp }, signingKey));
  // Don't cache rejected signing attempts — let the next caller retry.
  token.catch(() => tokenCache.delete(cacheKey));
  tokenCache.set(cacheKey, token, exp * 1000 - Date.now());
  return token;
}

export async function buildAlertThumbnailUrl(filePath: string, vaFilename: string, s3Bucket: string): Promise<string> {
  const token = await getDirectoryToken(filePath, s3Bucket);
  return `/api/v2.0/vms/alerts/thumbnail?token=${token}&f=${encodeURIComponent(vaFilename)}`;
}
