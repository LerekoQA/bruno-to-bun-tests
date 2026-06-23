import { sign } from "hono/jwt";

import { ONE_DAY } from "./time";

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

export async function buildAlertThumbnailUrl(filePath: string, vaFilename: string, s3Bucket: string): Promise<string> {
  const payload = {
    file_path: filePath,
    va_filename: vaFilename,
    s3_bucket: s3Bucket,
    exp: (Math.ceil(Date.now() / 1000 / ONE_DAY) + 1) * ONE_DAY,
  };
  const token = await sign(payload, await getSigningKey());
  return `/api/v2.0/vms/alerts/thumbnail?token=${token}`;
}
