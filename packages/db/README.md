# @photobook/db

Single source of truth for the PostgreSQL schema, versioned SQL migrations, the
Drizzle client and the idempotent content/catalog seed loader.

- `src/schema.ts` — Drizzle table definitions and enums.
- `migrations/*.up.sql` / `*.down.sql` — apply and roll back with `pnpm db:migrate`
  and `pnpm db:rollback`.
- `src/seed.ts` — loads `/content` into the database with key-based upserts.
- `src/test-utils.ts` — real PostgreSQL via testcontainers when
  `TEST_USE_TESTCONTAINERS=true`, otherwise the embedded PGlite PostgreSQL engine.

Migrations are plain SQL so they can be reviewed and tested; Drizzle Kit remains
available for generating future drafts (`pnpm --filter @photobook/db db:generate`).
