import { getAlertImageUrl } from "../s3";
import { buildAlertThumbnailUrl } from "./alertThumbnailToken";
import { logger as baseLogger } from "./logger";

const logger = baseLogger.child({ label: "ALERT-IMAGE-URLS" });

type ThumbnailSigner = (filePath: string, vaFilename: string, s3Bucket: string) => Promise<string>;

// Attach signed thumbnail/image URLs, dropping the raw storage fields (nullable on TS rows).
// URL generation is best-effort: a signing failure degrades that URL to null
export function attachAlertImageUrls<T extends { filePath: string | null; vaFilename: string | null; s3Bucket: string | null }>(
  rows: T[],
  signThumbnail: ThumbnailSigner = buildAlertThumbnailUrl,
) {
  return Promise.all(
    rows.map(async ({ filePath, vaFilename, s3Bucket, ...rest }) => {
      let thumbnailUrl: string | null = null;
      let imageUrl: string | null = null;

      if (filePath && vaFilename && s3Bucket) {
        try {
          thumbnailUrl = await signThumbnail(filePath, vaFilename, s3Bucket);
        } catch (err) {
          logger.warn("Failed to sign alert thumbnail URL; degrading to null", { err });
        }
        try {
          imageUrl = getAlertImageUrl(filePath, vaFilename, s3Bucket);
        } catch (err) {
          logger.warn("Failed to sign alert image URL; degrading to null", { err });
        }
      }

      return { ...rest, thumbnailUrl, imageUrl };
    }),
  );
}
