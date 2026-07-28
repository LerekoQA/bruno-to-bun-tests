import type { Context } from "hono";

// A chained proxy can append its own value to X-Forwarded-*, producing a comma-joined list
// (e.g. "https, http"); the first entry is the one set by the proxy closest to the client, i.e.
// the value that matters for the public origin.
function firstForwardedValue(header: string | undefined): string | undefined {
  return header?.split(",")[0]?.trim();
}

// Public origin of the incoming request. The alert-thumbnail route lives on this same server,
// so the request origin is the correct absolute base in every environment (proxied staging/prod
// via X-Forwarded-*, bare host in local dev).
export function requestOrigin(c: Context): string {
  const url = new URL(c.req.url);
  const proto = firstForwardedValue(c.req.header("x-forwarded-proto")) ?? url.protocol.replace(":", "");
  const host = firstForwardedValue(c.req.header("x-forwarded-host")) ?? c.req.header("host") ?? url.host;
  return `${proto}://${host}`;
}
