import { S3Client } from "bun";

import { logger as baseLogger } from "../util/logger";
import { ONE_WEEK } from "../util/time";

const logger = baseLogger.child({ label: "S3-CLIENTS" });

export const alertsS3Client = new S3Client({
  endpoint: process.env.DA_S3_ALERT_URL,
  accessKeyId: process.env.DA_S3_ALERT_KEY,
  secretAccessKey: process.env.DA_S3_ALERT_SECRET,
  region: process.env.DA_S3_ALERT_REGION,
});

logger.info("Alerts S3 client initialized", { endpoint: process.env.DA_S3_ALERT_URL });

const hasSecondaryAlertsS3Client =
  process.env.DA_S3_ALERT_URL_SECONDARY && process.env.DA_S3_ALERT_KEY_SECONDARY && process.env.DA_S3_ALERT_SECRET_SECONDARY;

export const secondaryAlertsS3Client = hasSecondaryAlertsS3Client
  ? new S3Client({
      endpoint: process.env.DA_S3_ALERT_URL_SECONDARY,
      accessKeyId: process.env.DA_S3_ALERT_KEY_SECONDARY,
      secretAccessKey: process.env.DA_S3_ALERT_SECRET_SECONDARY,
      bucket: process.env.DA_S3_ALERT_BUCKET_SECONDARY,
    })
  : undefined;

if (secondaryAlertsS3Client) {
  logger.info("Secondary alerts S3 client initialized", { endpoint: process.env.DA_S3_ALERT_URL_SECONDARY });
}

export function getAlertImageUrl(filePath: string, vaFilename: string, s3Bucket: string): string {
  return alertsS3Client.presign(`${filePath}/${vaFilename}`, {
    bucket: s3Bucket,
    expiresIn: ONE_WEEK,
  });
}

export function getAlertImageUrlByKey(s3Key: string, s3Bucket: string): string {
  return alertsS3Client.presign(s3Key, { bucket: s3Bucket, expiresIn: ONE_WEEK });
}

export function getSecondaryAlertImageUrl(filePath: string, vaFilename: string, s3BucketSecondary: string): string | null {
  if (!secondaryAlertsS3Client) {
    return null;
  }

  return secondaryAlertsS3Client.presign(`${filePath}/${vaFilename}`, {
    bucket: s3BucketSecondary,
    expiresIn: ONE_WEEK,
  });
}

export async function getAlertImageBytes(s3Key: string, s3Bucket: string): Promise<Uint8Array | null> {
  try {
    const file = alertsS3Client.file(s3Key, { bucket: s3Bucket });
    if (!(await file.exists())) {
      return null;
    }
    return await file.bytes();
  } catch (err) {
    logger.warn("Failed to read alert image bytes", { s3Key, s3Bucket, err });
    return null;
  }
}

export function getAlertVideoUrl(filePath: string, s3Bucket: string, vfFilename?: string): string | undefined {
  if (!vfFilename) {
    return undefined;
  }
  return alertsS3Client.presign(`${filePath}/${vfFilename}`, {
    bucket: s3Bucket,
    expiresIn: ONE_WEEK,
  });
}
