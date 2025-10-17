import type { MiddlewareHandler } from "hono";

import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "ZSTD-COMPRESS" });

export type ZstdCompressionOptions = {
  level?: number;
  threshold?: number;
  contentTypeFilter?: RegExp;
  verbose?: boolean;
};

// Default type filter supports common text-based formats
const DEFAULT_CONTENT_FILTER = /^(application\/json|application\/xml|text\/\S+)(;.*)?$/;

// TODO: Decide if we should keep this. We can just rely on edge compression (nginx, cloudflare, etc)
// Hono has some built-in middlewares for compression, but it relies on CompressionStream, which does not support zstd
// Zstd is an ideal fit for dynamic content compression. Browser support is good and it's fast. Upcoming features include shared dictionary compression
export function createZstdMiddleware({
  level = 3,
  threshold = 1024,
  contentTypeFilter = new RegExp(DEFAULT_CONTENT_FILTER),
  verbose = false,
}: ZstdCompressionOptions = {}): MiddlewareHandler {
  return async function zstdCompressionMiddleware(c, next) {
    // Early exit if the client does not accept zstd
    if (!c.req.header("Accept-Encoding")?.includes("zstd")) {
      return next();
    }

    await next();

    // Early exit if there is no response body or the response is not successful
    if (!c.res.body || c.res.status > 201) {
      return;
    }

    // Early exit if content type is not in applicableContentTypes
    const contentType = c.res.headers.get("Content-Type");
    if (contentTypeFilter && (!contentType || !contentTypeFilter.test(contentType))) {
      if (verbose) {
        logger.debug(`Content-Type ${contentType} is not in the filtered content types, skipping compression`);
      }
      return;
    }

    // Early exit if content length header is specified and is less than minLength
    const contentLength = c.res.headers.get("Content-Length");
    if (contentLength && +contentLength < threshold) {
      if (verbose) {
        logger.debug(`Content-Length header ${contentLength} is less than ${threshold}, skipping compression`);
      }
      return;
    }

    const tStart = performance.now();
    const inputBuffer = await Bun.readableStreamToArrayBuffer(c.res.body);

    // Skip compression if the input buffer is less than minLength
    const skipCompression = inputBuffer.byteLength < threshold;
    const outputBuffer = skipCompression ? inputBuffer : await Bun.zstdCompress(inputBuffer, { level: level });
    if (skipCompression && verbose) {
      logger.debug(`Buffer length ${inputBuffer.byteLength} is less than ${threshold}, skipping compression`);
    }

    // We still have to construct a new Response regardless of compression because we've already consumed the stream at this point
    c.res = new Response(outputBuffer, {
      headers: c.res.headers,
      status: c.res.status,
      statusText: c.res.statusText,
    });

    if (!skipCompression) {
      c.res.headers.set("Content-Encoding", "zstd");
    }
    c.res.headers.set("Content-Length", outputBuffer.byteLength.toString());

    const dt = performance.now() - tStart;
    if (verbose && !skipCompression) {
      const compressionPercent = (100.0 * outputBuffer.byteLength) / inputBuffer.byteLength;
      logger.debug(
        `Compressed ${contentType} response from ${inputBuffer.byteLength} bytes to ${outputBuffer.byteLength} bytes (${compressionPercent.toFixed(2)}%) using zstd-${level} in ${dt.toFixed(1)}ms`,
      );
    }
  };
}
