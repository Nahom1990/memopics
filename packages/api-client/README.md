# @photobook/api-client

Typed `openapi-fetch` client for the Luma API.

`pnpm --filter @photobook/api-client generate` boots the Fastify app in-process,
writes `apps/api/openapi.json`, regenerates `src/schema.d.ts` and formats both.
Both files are committed. `pnpm api:check` fails if either is stale.
