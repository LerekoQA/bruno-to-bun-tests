import type { Context } from "hono";
import { logger } from "./logger";
import { ApiError } from "./errors";

export function errorTitle(error: Error | undefined): string {
  if (error instanceof ApiError && error.body) {
    const body = error.body as { errors?: Array<{ title?: string }> };
    return body.errors?.[0]?.title ?? error.message;
  }
  return error?.message ?? "Unknown error";
}

export function errorResponse(c: Context, result: { status: number; error?: Error }, fallbackMsg: string) {
  const error = errorTitle(result.error);
  if (result.status === 402) {
    return c.json({ message: "No-IP account limit reached", error }, 402);
  }
  if (result.status === 429) {
    return c.json({ message: "No-IP rate limit exceeded" }, 429);
  }
  if (result.status === 409) {
    return c.json({ message: `${fallbackMsg} (conflict)`, error }, 409);
  }
  logger.error(`${fallbackMsg} (${result.status}):`, result.error);
  return c.json({ message: fallbackMsg, error }, 500);
}
