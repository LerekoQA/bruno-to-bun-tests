import { S3Client } from "bun";

import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "S3-CLIENTS" });

export const alertsS3Client = new S3Client({
  endpoint: process.env.DA_S3_ALERT_URL,
  accessKeyId: process.env.DA_S3_ALERT_KEY,
  secretAccessKey: process.env.DA_S3_ALERT_SECRET,
  region: process.env.DA_S3_ALERT_REGION,
});

logger.info(`Alerts S3 client initialized with endpoint: ${process.env.DA_S3_ALERT_URL}`);
