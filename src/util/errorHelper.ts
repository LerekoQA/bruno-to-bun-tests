import { ApiError } from "./errors";

export function errorTitle(error: Error | undefined): string {
  if (error instanceof ApiError && error.body) {
    const body = error.body as { errors?: Array<{ title?: string }> };
    return body.errors?.[0]?.title ?? error.message;
  }
  return error?.message ?? "Unknown error";
}
