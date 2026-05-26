export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForbiddenError";
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "NoIpApiError";
  }
}

export class RateLimitError extends ApiError {
  constructor(public readonly retryAfterMs?: number) {
    super("No-IP API rate limit exceeded", 429);
    this.name = "NoIpRateLimitError";
  }
}

export class AuraApiError extends ApiError {
  constructor(message: string, status: number, body?: unknown) {
    super(message, status, body);
    this.name = "AuraApiError";
  }
}
