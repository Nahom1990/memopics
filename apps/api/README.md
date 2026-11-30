# @photobook/api

Fastify HTTP API skeleton (Phase 0).

- `GET /health` — liveness, includes request id and dependency configuration state.
- `GET /ready` — readiness; returns 503 until Postgres/Redis/storage are wired in Phase 1.
- RFC 7807 `application/problem+json` errors, request ids, helmet, CORS allow-list,
  structured pino logs, graceful shutdown and optional Sentry.

Phase 1 adds Zod-validated domain routes, OpenAPI and typed client generation.
