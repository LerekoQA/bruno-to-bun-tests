# Case Conversion

Internal code uses `camelCase`. Some external APIs use `snake_case`, some don't — check the client before assuming.

Before adding a method to a `ky` client, look at its `ky.create` hooks:

- **Installs `beforeRequest()`/`afterResponse()` from `src/util/hook.ts`** (internalApi, deepapi, noip, wireguard): conversion is automatic. Pass camelCase objects to `json`/`searchParams` and read camelCase off responses. Do not hand-write snake_case keys or add mapping helpers.
- **Does not install them** (dolynk, aura): the API is not snake_case. Match its wire format literally.

When setting up a **new** client, check the upstream API's wire format first. If it is snake_case, install `beforeRequest()`/`afterResponse()` in the `ky.create` hooks so the whole client converts in one place, rather than converting per method. If it is not, install neither and match its format literally.

Outside `ky` clients (Elasticsearch docs, raw payloads, JWT claims), use `convertCase` from `src/util/cases.ts` — `convertCase(obj)` for snake_case → camelCase, `convertCase(obj, false)` for the reverse. `toSnakeCase` is for single keys only.