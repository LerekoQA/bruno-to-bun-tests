import { sign } from "hono/jwt";

import { ONE_HOUR } from "./time";

// Signs one token for an inference frame, used to build the absolute V1 byte-range URL.
export async function signInferenceImageToken(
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

  return sign(payload, secret);
}

// V1 serves the full-size frame via a byte-range read out of the TAR archive.
export function buildInferenceImageUrlFromToken(token: string): string {
  const baseUrl = process.env.DA_MANAGEMENT_SERVER_URL;
  return `${baseUrl}/api/v1/inference_image?token=${token}`;
}

export async function buildInferenceImageUrl(
  trackId: string,
  filename: string,
  startByte: number,
  endByte: number,
  s3Bucket: string,
  s3Url: string,
  filePath: string,
): Promise<string> {
  const token = await signInferenceImageToken(trackId, filename, startByte, endByte, s3Bucket, s3Url, filePath);
  return buildInferenceImageUrlFromToken(token);
}
