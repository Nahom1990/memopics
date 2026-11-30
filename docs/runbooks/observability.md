# Observability and error conventions

Phase 0 establishes conventions that later phases must extend, not replace.

## Request ids

- Every HTTP request gets an `x-request-id` response header.
- A caller-supplied id is accepted only when it matches `^[A-Za-z0-9._:-]{8,128}$`;
  otherwise a UUID is generated. This prevents log injection and unbounded values.
- Node services use `resolveRequestId` from `@photobook/config/logger`. The AI
  service implements the same rule in `services/ai/app/main.py`.
- Propagate the id to downstream calls and background jobs. Never put it in a URL
  query string.

## Structured logs

Node services use pino (JSON in production, pretty in API development). The AI service
uses a minimal JSON formatter with the same top-level fields.

```json
{
  "level": 30,
  "time": "2026-11-29T12:00:00.000Z",
  "service": "api",
  "requestId": "8f0f...",
  "msg": "request completed"
}
```

Rules:

- Log identifiers, counts, durations and outcomes — not photo contents, captions,
  addresses, payment data, tokens or raw headers.
- Redaction paths are configured centrally (`REDACT_PATHS`) and include
  authorization, cookies, passwords, tokens and secrets.
- Use `fatal`/`error` for actionable failures, `warn` for rejected requests, `info`
  for lifecycle events, `debug` for local detail. Health probes should not flood
  production logs.
- Never log a whole environment object or a parsed config containing secrets.

## Error responses (RFC 7807)

API and AI errors use `application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "Not Found",
  "status": 404,
  "detail": "The requested resource does not exist.",
  "instance": "/v1/missing",
  "requestId": "8f0f..."
}
```

- 4xx responses may include a safe `detail` and, for validation, an `errors` array
  with field paths and messages.
- 5xx responses never include stack traces, SQL, file paths or internal messages.
  The request id is the support handle.
- Validation errors are 400/422, auth is 401/403, missing is 404, conflicts are 409,
  rate limits are 429.
- The web app has route-level and global error boundaries. They show recovery
  actions, not internal details.

## Health endpoints

- `/health` is **liveness**: the process can serve requests. It must not depend on
  Postgres, Redis or S3, otherwise a transient dependency outage causes restarts.
- `/ready` (API) is **readiness**: it returns 503 until real dependency probes are
  wired. Phase 0 intentionally reports `not_checked` rather than a false `ok`.
- `scripts/healthcheck.mjs` probes web, API, worker and AI. Use `--wait` to retry.

## Sentry

- Optional. Set `SENTRY_DSN` (server) or `NEXT_PUBLIC_SENTRY_DSN` (browser) to enable.
- Without a DSN, no SDK is initialised and nothing leaves the process.
- `tracesSampleRate` is 0.1 in production and 1 in development.
- Do not attach request bodies, cookies, authorization headers or photo URLs with
  credentials. Scrub before enabling in production.

## Local debugging checklist

1. `pnpm health` — is the process up?
2. Check the service log for `requestId` and the matching response header.
3. For API 5xx, search logs by `requestId`; the response detail is intentionally
   generic.
4. For a stuck AI request, check `/health` and the uvicorn log; `--reload` only watches
   `services/ai/app`.
5. For CI-only failures, reproduce with `CI=true` and the same Node version.
