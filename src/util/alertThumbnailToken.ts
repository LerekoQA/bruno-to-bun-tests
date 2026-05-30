import { sign } from "hono/jwt";

import { ONE_DAY } from "./time";

// Import the HMAC key once at module load. hono/jwt's sign() detects a
// pre-imported CryptoKey and skips its per-call importKey round-trip,
// which is a per-alert allocation at high alert volumes.
const keyPromise = crypto.subtle.importKey(
  "raw",
  new TextEncoder().encode(process.env.DA_INFERENCE_IMAGE_JWT_SECRET),
  { name: "HMAC", hash: "SHA-256" },
  false,
  ["sign"],
);

export async function buildAlertThumbnailUrl(filePath: string, vaFilename: string, s3Bucket: string): Promise<string> {
  const payload = {
    file_path: filePath,
    va_filename: vaFilename,
    s3_bucket: s3Bucket,
    exp: (Math.ceil(Date.now() / 1000 / ONE_DAY) + 1) * ONE_DAY,
  };
  const token = await sign(payload, await keyPromise);
  return `/api/v2.0/vms/alerts/thumbnail?token=${token}`;
}
