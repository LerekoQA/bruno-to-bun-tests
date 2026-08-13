# Code Style

## Model IDs

Any Zod field holding a database row id — `id`, `siteId`, `orgId`, `hubId`, arrays like `orgTree` — uses `ModelIdSchema` from `@/models/common/modelId`, not a hand-written `z.number().int()`. Compose modifiers on it (`ModelIdSchema.nullable()`, `.optional()`, `z.array(ModelIdSchema)`). The matching TypeScript type is `ModelId` from the same module.

This applies to schemas for external API responses too, not just our own request/response models.

## Test helpers

When a test needs to stub `globalThis.fetch`, use the shared `stubFetch`/`restoreFetch` helpers from `src/tests/helpers/stubFetch.ts` instead of redefining a local fetch stub. Call `afterEach(restoreFetch)` to restore the real fetch between tests. If a test suite needs behaviour the helper doesn't cover, extend the helper rather than forking it.
