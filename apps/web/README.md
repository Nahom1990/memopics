# @photobook/web

Next.js (App Router) storefront and, from Phase 4, the editor workspace.

Phase 0 provides:

- a responsive, accessible landing page proving the design-system wiring;
- `/api/health` liveness endpoint with request id;
- security headers, error/not-found/loading boundaries;
- optional Sentry server instrumentation.

Run from the repository root with `pnpm dev`, or only the web app with
`pnpm --filter @photobook/web dev`.
