# DB Queries

Database access belongs in `src/db/queries/<table>.ts`, never inline in route handlers or other modules.

- Route handlers call exported query functions; they do not import `db` or table schemas.
- Put each query in the file named after its primary table (`hubs.ts`, `sites.ts`, ...).
- Type id params as `ModelId` from `@/models/common/modelId`.
- Let return types be inferred unless a public shape is needed; export a derived type (`Awaited<ReturnType<typeof ...>>[number]`) rather than hand-writing row shapes.
- Query functions do not throw HTTP errors and do not log activity — they return rows (or `undefined`) and the caller decides.