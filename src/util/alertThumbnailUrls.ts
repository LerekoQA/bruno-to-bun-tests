import { buildAlertThumbnailUrl } from "./alertThumbnailToken";
import { logger as baseLogger } from "./logger";

const logger = baseLogger.child({ label: "ALERT-THUMBNAIL-URLS" });

type ThumbnailSigner = (filePath: string, vaFilename: string, s3Bucket: string) => Promise<string>;

// Attach the signed thumbnail URL, dropping the raw storage fields (nullable on TS rows). Signing is
// best-effort: a failure degrades the URL to null
export function attachAlertThumbnailUrls<T extends { filePath: string | null; vaFilename: string | null; s3Bucket: string | null }>(
  rows: T[],
  signThumbnail: ThumbnailSigner = buildAlertThumbnailUrl,
) {
  return Promise.all(
    rows.map(async ({ filePath, vaFilename, s3Bucket, ...rest }) => {
      let thumbnailUrl: string | null = null;

      if (filePath && vaFilename && s3Bucket) {
        try {
          thumbnailUrl = await signThumbnail(filePath, vaFilename, s3Bucket);
        } catch (err) {
          logger.warn("Failed to sign alert thumbnail URL; degrading to null", { err });
        }
      }

      return { ...rest, thumbnailUrl };
    }),
  );
}
