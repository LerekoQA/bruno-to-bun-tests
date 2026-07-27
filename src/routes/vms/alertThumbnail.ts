import { Readable } from "node:stream";
import type { S3File } from "bun";

import { Hono } from "hono";
import { verify } from "hono/jwt";
import sharp from "sharp";
import { z } from "zod";

import { alertsS3Client, secondaryAlertsS3Client } from "@/s3";
import { resolveThumbnailFilename, ThumbnailTokenPayloadSchema } from "@/util/alertThumbnailToken";
import { logger as baseLogger } from "@/util/logger";
import { ONE_DAY } from "@/util/time";
import { zQueryValidator } from "@/util/zodHelpers";

sharp.cache(false);

const logger = baseLogger.child({ label: "ALERT-THUMBNAIL" });

const alertThumbnailRouter = new Hono();

// Cap requested dimensions. 2048 covers the GUI's largest ask (1024px grid step × HiDPI device pixel ratio).
const MAX_DIMENSION = 2048;

const querySchema = z.object({
  token: z.string(),
  f: z.string().optional(),
  width: z.coerce.number().int().positive().optional(),
  height: z.coerce.number().int().positive().optional(),
  quality: z.coerce.number().int().min(1).max(100).default(65),
});

alertThumbnailRouter.get("/", zQueryValidator(querySchema), async c => {
  const { token, f, quality } = c.req.valid("query");
  const rawHeight = c.req.valid("query").height;
  const rawWidth = c.req.valid("query").width ?? (rawHeight ? undefined : 64);

  // Clamp (not reject) so oversized requests degrade to a soft image, not a 400.
  const width = rawWidth === undefined ? undefined : Math.min(rawWidth, MAX_DIMENSION);
  const height = rawHeight === undefined ? undefined : Math.min(rawHeight, MAX_DIMENSION);

  let decoded: unknown;
  try {
    const secret = process.env.DA_INFERENCE_IMAGE_JWT_SECRET;
    decoded = await verify(token, secret, "HS256");
  } catch {
    return c.json({ errorMessage: "Invalid or expired token" }, 401);
  }
  const payload = ThumbnailTokenPayloadSchema.safeParse(decoded);
  if (!payload.success) {
    return c.json({ errorMessage: "Invalid token payload" }, 401);
  }

  const vaFilename = resolveThumbnailFilename(payload.data, f);
  if (!vaFilename) {
    return c.json({ errorMessage: "Invalid or missing filename" }, 422);
  }

  const s3Key = `${payload.data.file_path}/${vaFilename}`;

  try {
    let s3File: S3File;
    // Defer to secondary (GCP) alert bucket for thumbnails if it exists
    if (secondaryAlertsS3Client && process.env.DA_S3_ALERT_BUCKET_SECONDARY) {
      s3File = secondaryAlertsS3Client.file(s3Key, { bucket: process.env.DA_S3_ALERT_BUCKET_SECONDARY });
    } else {
      s3File = alertsS3Client.file(s3Key, { bucket: payload.data.s3_bucket });
    }

    // Start exists check in parallel with transform stream
    const existsPromise = s3File.exists();
    const transform = sharp().resize({ width, height, withoutEnlargement: true }).jpeg({ quality });
    const upstream = Readable.fromWeb(s3File.stream());
    upstream.pipe(transform);

    const output = await new Promise<Buffer | null>(resolve => {
      transform.toBuffer().then(resolve, () => resolve(null));
      existsPromise.then(exists => {
        // Short-circuit to 404 if the file doesn't exist
        if (!exists) {
          resolve(null);
        }
      });
    });

    if (output) {
      return new Response(output, {
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": `public, max-age=${ONE_DAY}, immutable`,
        },
      });
    }

    // Stream failed — destroy both ends so the underlying S3 WebReadableStream
    // is cancelled, then use the exists check to differentiate 404 vs 500
    upstream.destroy();
    transform.destroy();
    if (!(await existsPromise)) {
      return c.json({ errorMessage: "Image not found" }, 404);
    }
    return c.json({ errorMessage: "Failed to process thumbnail" }, 500);
  } catch (err) {
    logger.error("Thumbnail processing error", err);
    return c.json({ errorMessage: "Failed to process thumbnail" }, 500);
  }
});

export default alertThumbnailRouter;
