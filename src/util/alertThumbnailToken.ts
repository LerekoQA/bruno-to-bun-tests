import { sign } from "hono/jwt";

import { ONE_DAY } from "./time";

export async function buildAlertThumbnailUrl(filePath: string, vaFilename: string, s3Bucket: string): Promise<string> {
  const secret = process.env.DA_INFERENCE_IMAGE_JWT_SECRET;
  const payload = {
    file_path: filePath,
    va_filename: vaFilename,
    s3_bucket: s3Bucket,
    exp: (Math.ceil(Date.now() / 1000 / ONE_DAY) + 1) * ONE_DAY, // Expire at the end of the following day
  };

  const token = await sign(payload, secret);
  return `/api/v2.0/vms/alerts/thumbnail?token=${token}`;
}
