# Code Style

## Test helpers

When a test needs to stub `globalThis.fetch`, use the shared `stubFetch`/`restoreFetch` helpers from `src/tests/helpers/stubFetch.ts` instead of redefining a local fetch stub. Call `afterEach(restoreFetch)` to restore the real fetch between tests. If a test suite needs behaviour the helper doesn't cover, extend the helper rather than forking it.
