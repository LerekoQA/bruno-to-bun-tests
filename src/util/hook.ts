import { isHTTPError, type AfterResponseHook, type BeforeErrorHook, type BeforeRequestHook } from "ky";

import { convertCase, toSnakeCase } from "./cases";
import { ApiError, RateLimitError } from "./errors";

export function beforeRequest({ caseTransform = true } = {}): BeforeRequestHook {
  return async ({ request }) => {
    const url = new URL(request.url);
    const newParams = new URLSearchParams();
    url.searchParams.forEach((value, key) => {
      newParams.set(caseTransform ? toSnakeCase(key) : key, value);
    });
    url.search = newParams.toString();

    const contentType = request.headers.get("Content-Type") ?? "";
    if (!contentType.includes("application/json")) {
      return new Request(url.toString(), { method: request.method, headers: request.headers, body: request.body, signal: request.signal });
    }

    const body = await request.text();
    if (!body) {
      return new Request(url.toString(), { method: request.method, headers: request.headers, signal: request.signal });
    }

    return new Request(url.toString(), {
      method: request.method,
      headers: request.headers,
      body: caseTransform ? JSON.stringify(convertCase(JSON.parse(body), false)) : body,
      signal: request.signal,
    });
  };
}

export function afterResponse({ caseTransform = true } = {}): AfterResponseHook {
  return async ({ response }) => {
    const contentType = response.headers.get("Content-Type") ?? "";
    if (!contentType.includes("application/json")) {
      return response;
    }

    const text = await response.clone().text();
    if (!text) {
      return response;
    }

    return new Response(caseTransform ? JSON.stringify(convertCase(JSON.parse(text), true)) : text, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
}

export function beforeError(serviceLabel: string): BeforeErrorHook {
  return async ({ error }) => {
    if (!isHTTPError(error)) {
      return error;
    }
    const { response } = error;
    if (response.status === 429) {
      return new RateLimitError();
    }
    return new ApiError(
      `${serviceLabel} ${error.request.method} ${error.request.url} returned ${response.status}`,
      response.status,
      error.data,
    );
  };
}
