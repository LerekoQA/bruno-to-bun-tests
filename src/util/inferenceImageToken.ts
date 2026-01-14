import { sign } from "hono/jwt";

import { ONE_HOUR } from "./time";

export async function buildInferenceImageUrl(
  trackId: string,
  filename: string,
  startByte: number,
  endByte: number,
  s3Bucket: string,
  s3Url: string,
  filePath: string,
): Promise<string> {
  const secret = process.env.DA_INFERENCE_IMAGE_JWT_SECRET;
  const ttl = process.env.DA_INFERENCE_IMAGE_CACHE_TTL ? Number(process.env.DA_INFERENCE_IMAGE_CACHE_TTL) : ONE_HOUR;

  const payload = {
    track_id: trackId,
    filename,
    start_byte: startByte,
    end_byte: endByte,
    s3_bucket: s3Bucket,
    s3_url: s3Url,
    file_path: filePath,
    exp: Math.floor(Date.now() / 1000) + ttl,
  };

  const token = await sign(payload, secret);
  const baseUrl = process.env.DA_MANAGEMENT_SERVER_URL;
  return `${baseUrl}/api/v1/inference_image?token=${token}`;
}
