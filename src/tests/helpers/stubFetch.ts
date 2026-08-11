const realFetch = globalThis.fetch;

// ky invokes fetch with a Request object; normalize to (url, body string) for the handlers.
export function stubFetch(handler: (url: string, body?: string) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (input instanceof Request) {
      return handler(input.url, await input.clone().text());
    }
    return handler(String(input), init?.body ? String(init.body) : undefined);
  }) as typeof fetch;
}

export function restoreFetch() {
  globalThis.fetch = realFetch;
}
