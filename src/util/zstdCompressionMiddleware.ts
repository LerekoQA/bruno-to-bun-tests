import type { MiddlewareHandler } from "hono";

type ZstdCompressionOptions = {
  level?: number;
  minLength?: number;
  contentTypeFilter?: RegExp;
  verbose?: boolean;
};

// Default type filter supports common text-based formats
const DEFAULT_CONTENT_FILTER = /^(application\/json|application\/xml|text\/\S+)(;.*)?$/;

export function createZstdCompressionMiddleware({
  level = 3,
  minLength = 1024,
  contentTypeFilter = new RegExp(DEFAULT_CONTENT_FILTER),
  verbose = false,
}: ZstdCompressionOptions = {}): MiddlewareHandler {
  return async function zstdCompressionMiddleware(c, next) {
    await next();

    // Early exit if the client does not accept zstd or there's no body to compress, or if the response is not successful
    const acceptsEncoding = c.req.header("Accept-Encoding")?.includes("zstd");
    if (!acceptsEncoding || !c.res.body || c.res.status > 201) {
      return;
    }

    // Early exit if content type is not in applicableContentTypes
    const contentType = c.res.headers.get("Content-Type");
    if (contentTypeFilter && (!contentType || !contentTypeFilter.test(contentType))) {
      if (verbose) {
        console.debug(`Content-Type ${contentType} is not in the filtered content types, skipping compression`);
      }
      return;
    }

    // Early exit if content length header is specified and is less than minLength
    const contentLength = c.res.headers.get("Content-Length");
    if (contentLength && +contentLength < minLength) {
      if (verbose) {
        console.debug(`Content-Length header ${contentLength} is less than ${minLength}, skipping compression`);
      }
      return;
    }

    const tStart = performance.now();
    const inputBuffer = await Bun.readableStreamToArrayBuffer(c.res.body);

    // Skip compression if the input buffer is less than minLength
    const skipCompression = inputBuffer.byteLength < minLength;
    const outputBuffer = skipCompression ? inputBuffer : await Bun.zstdCompress(inputBuffer, { level: level });
    if (skipCompression && verbose) {
      console.debug(`Buffer length ${inputBuffer.byteLength} is less than ${minLength}, skipping compression`);
      console.log(c.res.status, c.res.statusText, contentType);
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
      console.debug(
        `Compressed ${contentType} response from ${inputBuffer.byteLength} bytes to ${outputBuffer.byteLength} bytes (${compressionPercent.toFixed(2)}%) using zstd-${level} in ${dt.toFixed(1)}ms`,
      );
    }
  };
}
