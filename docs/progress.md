# Progress

> Source of truth for WHAT: [`spec.md`](../spec.md). Source of truth for ORDER:
> [`plan.md`](../plan.md). One phase at a time; stop and report at each gate.

## Status board

| Phase | Title                              | Status  | Completed  |
| ----- | ---------------------------------- | ------- | ---------- |
| 0     | Foundations & tooling              | ✅ done | 2026-11-30 |
| 1     | Data model, auth & catalog backend | ✅ done | 2026-12-01 |
| 2     | Public storefront                  | ⬜      | —          |
| 3     | Project creation & upload pipeline | ⬜      | —          |
| 4     | Editor core                        | ⬜      | —          |
| 5     | Editor advanced features & mobile  | ⬜      | —          |
| 6     | Smart creation (AI service)        | ⬜      | —          |
| 7     | Rendering & print-ready output     | ⬜      | —          |
| 8     | Pricing, cart, checkout & payments | ⬜      | —          |
| 9     | Proofing & admin back office       | ⬜      | —          |
| 10    | Hardening & launch                 | ⬜      | —          |

---

## Phase 0 — Foundations & tooling

**Goal:** a clean, reproducible, CI-backed monorepo skeleton.

### Checklist

- [x] Task 0.1 — pnpm + Turborepo monorepo using spec §11.2 layout; Node 22 LTS pinned in `.nvmrc` and `engines`.
- [x] Task 0.2 — strict TypeScript base, ESLint flat config, Prettier, EditorConfig, Husky + lint-staged, commitlint.
- [x] Task 0.3 — design tokens + Tailwind preset in `packages/ui`; Button, Input, Label, Chip, Card, Dialog, Sheet, Accordion, Toast on Radix; Storybook with a11y addon.
- [x] Task 0.4 — Next.js App Router web, Fastify API, Fastify worker and FastAPI AI skeletons, each with health endpoint.
- [x] Task 0.5 — Compose stack (Postgres, Redis, MinIO, Mailpit, AI), one-command `pnpm dev`, seed placeholder, MinIO bucket init.
- [x] Task 0.6 — per-app typed env validation (Zod/Pydantic), `.env.example`, `.env` ignored, gitleaks config and scan command.
- [x] Task 0.7 — GitHub Actions for install cache, format, lint, typecheck, unit, coverage, build, Storybook, Docker builds, CodeQL, audit, gitleaks and Playwright; PR template; CODEOWNERS.
- [x] Task 0.8 — pino structured logs, request IDs, RFC 7807 errors, redaction, graceful shutdown, optional Sentry.
- [x] Task 0.9 — README onboarding, ADR 0001, ADR 0002, this progress file, backlog, licence register, observability runbook.

### Summary

- Created a pnpm/Turborepo monorepo on Node 22 with strict configs.
- Added shared config: tsconfig presets, ESLint, env parsing, logger.
- Built accessible UI tokens, Tailwind preset and nine Radix components.
- Added Storybook 10 with the accessibility addon and stories.
- Bootstrapped Next.js, Fastify API, worker and FastAPI health services.
- Added Docker Compose infra, Dockerfiles and one-command dev orchestration.
- Added typed environment templates, redaction, gitleaks and no-secret defaults.
- Added request IDs, RFC 7807 errors, graceful shutdown and optional Sentry.
- Added Vitest, Testing Library, pytest, Playwright, axe and coverage gates.
- Added CI, PR template, CODEOWNERS, dependabot and documentation set.

### Decisions & deviations

- ADR 0001 establishes the ADR process: [`docs/adr/0001-record-architecture-decisions.md`](adr/0001-record-architecture-decisions.md).
- ADR 0002 records the monorepo tooling baseline and deliberate version pinning: [`docs/adr/0002-monorepo-tooling.md`](adr/0002-monorepo-tooling.md).
- ADR 0003 records the owner decisions after Phase 0 (brand, domain, currency, payments, hosting, storage, email, legal, analytics, licence, Valkey): [`docs/adr/0003-owner-decisions.md`](adr/0003-owner-decisions.md).
- ADR 0004 records the manual-payment decision and backlog for provider webhooks/refunds: [`docs/adr/0004-manual-payments.md`](adr/0004-manual-payments.md).
- ADR 0005 defers compute hosting to Phase 10: [`docs/adr/0005-hosting-deferral.md`](adr/0005-hosting-deferral.md).
- TypeScript 5.9 and ESLint 9 are pinned because `typescript-eslint` 8.x does not support TS 7 and plugin support for ESLint 10 is not complete. Upgrade is a tracked tooling change.
- Tailwind 3.4 is pinned because the spec requires one reusable preset consumed by web and Storybook; the Tailwind 4 CSS-first migration is deferred.
- Vitest 4 and `@testing-library/jest-dom` 7 are pinned together; jest-dom 8 requires Vitest 5.
- Fastify 5 rejects a pino instance in `logger`; services pass logger options and rely on Fastify-managed pino. This was caught by the live health check, not unit tests.
- `NODE_ENV` is intentionally absent from `.env.example`; loading it into `next build` produced a development build and broke static generation.
- Playwright uses the installed Chrome channel to avoid the Playwright CDN in constrained networks; CI installs Chrome explicitly.
- Redis was replaced with Valkey after the owner decision; MinIO is local-only. See ADR 0003 and `docs/licenses.md`.
- Phase 0 was closed before the owner decisions and Phase 1 work began.

### How to run / verify

```bash
# Fresh clone or this worktree
corepack enable
pnpm install                 # creates .env from .env.example
pnpm dev                     # infra + AI + web + API + worker
pnpm health                  # web:3000, api:4000, worker:4100, ai:8000
pnpm test:e2e                # 12 Playwright checks, desktop + mobile
```

```bash
# Full gate
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:coverage
pnpm build
pnpm build:storybook
pnpm test:e2e
pnpm health
```

```bash
# Infra only (Docker daemon required)
docker compose config -q
pnpm infra:up
pnpm infra:down
```

### Test & quality results

- unit/integration: **58 passed** (UI 23, API 13, config 11, worker 4, AI 4, web 3).
- e2e: **12 passed** (desktop + mobile; landing render, health payload, axe, 360/768/1280 overflow).
- coverage: UI 99.0% statements, config 96.2%, API 100% lines, worker 100%, web 100% lines, AI 94%.
- accessibility: **0 serious/critical** axe violations on the Phase 0 landing page at both projects.
- responsive: no horizontal overflow at **360 / 768 / 1280 px**.
- lint: `pnpm lint` passed; format: `pnpm format:check` passed.
- typecheck: TypeScript and `uv run mypy app` passed.
- build: Next production build, tsup API/worker bundles, Python compile check passed.
- storybook: static build with a11y addon passed.
- health: web, API, worker and AI returned 200 via `pnpm health`.
- Docker: `docker compose config -q` passed; runtime start was blocked by the environment (see known issues).
- Python: `ruff check`, `ruff format --check`, `mypy` and `pytest` passed.
- clean clone: copied the tree without build artifacts, ran `pnpm install --frozen-lockfile`, `uv sync --frozen`, `pnpm dev`; `pnpm health --wait` returned 200 for all four services.
- CI: workflow added; local equivalents pass. First GitHub-hosted run is pending a remote.
- Phase completion gate: all tasks ticked, lint/typecheck/test/build pass, E2E pass, responsive and axe pass, docs updated, progress complete, clean-clone boot verified.

### Known issues / follow-ups

- **Docker runtime not verified here.** The Docker daemon is off and cannot be started without a password; rootless Podman is present but registry DNS is blocked. Compose syntax validates and the apps/AI boot without infra. Verify `pnpm infra:up` plus bucket initialization on a Docker-enabled host or in CI.
- **Playwright browser CDN blocked.** The config uses `channel: "chrome"` and the system Chrome; CI runs `playwright install --with-deps chrome`. Revisit if Chrome is unavailable on a runner.
- **Two moderate, dev-only audit findings.** Transitive `glob`/`minimatch` under Storybook's docgen plugin are flagged; no high/critical findings. Upgrade Storybook/plugin or add overrides in a tooling change.
- **Deliberate version lag.** TypeScript 5.9, ESLint 9, Tailwind 3.4 and Vitest 4 are intentionally behind the newest majors; see ADR 0002.
- **No Lighthouse budgets yet.** Performance and Lighthouse CI belong to Phase 2; Phase 0 only verifies render and responsive basics.
- **CI is unexecuted on GitHub.** There is no remote yet. The workflow mirrors the local gate, including Docker builds and CodeQL.
- **Production secrets and infrastructure are placeholders.** No real SMTP/Resend, object-storage or Sentry credentials exist. Payment collection is manual by owner decision.
- **README clone URL and CODEOWNERS handle are placeholders.** The brand/domain/currency decisions are resolved; contact email, social URLs, hosting choice and legal review remain open.

## Phase 1 — Data model, auth & catalog backend

**Goal:** database, migrations, auth, catalog APIs and seed content.

### Checklist

- [x] Task 1.1 — PostgreSQL schema, UUIDv7 function, paired up/down SQL migrations, indexes, constraints, migration runner and rollback test.
- [x] Task 1.2 — Auth.js email magic link (Mailpit local, Resend production), optional Google OAuth, guest sessions, claim-on-signup, RBAC and admin 2FA scaffold.
- [x] Task 1.3 — Fastify + Zod boundaries, OpenAPI/Swagger, RFC 7807 errors, CORS, helmet, request ids, rate limits and idempotency table groundwork.
- [x] Task 1.4 — Catalog groups/series/templates/filter/detail and content FAQ/about/settings endpoints.
- [x] Task 1.5 — Idempotent seed with 5 groups, 8 gift recipients, 5 travel countries, 13 series + Custom, 31 templates, FAQ/About and 45 original SVGs.
- [x] Task 1.6 — Generated OpenAPI document and `@photobook/api-client` typed `openapi-fetch` client with a stale-artifact check.
- [x] Task 1.7 — Domain/unit tests, API integration tests, Auth.js magic-link flow test, full authorization matrix and testcontainers PostgreSQL CI job.

### Summary

- Added shared `@photobook/db`, `@photobook/auth`, `@photobook/api-client` and ETB/manual-payment domain helpers.
- Migrations create identity, Auth.js, guest, catalog, site settings, project/file stubs, idempotency and audit tables.
- Seed is key-based and idempotent; every series has at least two templates; travel countries and gift recipients are data-driven.
- Fastify serves catalog, content, session, guest and protected admin routes with Zod-validated requests/responses and 120/min rate limits.
- Auth.js uses a database session strategy, custom email adapter, optional Google provider and guest claim on sign-in.
- Admin routes require role `admin` and 2FA enabled; TOTP enrolment/verification is explicitly deferred to Phase 9.

### Decisions & deviations

- ADR 0006 records UUIDv7, role enum, migration strategy, guest token hash, API contract and PGlite/testcontainers testing: [`docs/adr/0006-phase-1-data-auth-api.md`](adr/0006-phase-1-data-auth-api.md).
- Roles are a PostgreSQL enum plus request-time `guest`, not a roles table. Admin 2FA is enforced by policy but the setup UI is Phase 9.
- The normal suite uses embedded PGlite; `pnpm test:postgres` and CI use PostgreSQL 16 via testcontainers.
- OpenAPI is generated from the running Fastify app. `apps/api/openapi.json` and `packages/api-client/src/schema.d.ts` are committed and checked in CI.
- Contact/social settings are stripped when empty rather than returned as blank links.
- Manual payment receipts/orders tables are Phase 8; Phase 1 adds the money/manual-payment domain and idempotency table only.

### How to run / verify

```bash
pnpm install
pnpm infra:up             # Postgres, Valkey, MinIO, Mailpit (Docker required)
pnpm db:migrate
pnpm db:seed
pnpm dev                  # web:3000, API:4000, worker:4100, docs at /docs
curl 'http://localhost:4000/v1/catalog/templates?group=travel'
curl 'http://localhost:4000/v1/catalog/templates?group=gifts-for-baby'
pnpm test:postgres        # real PostgreSQL via testcontainers (Docker required)
pnpm api:check
```

Auth locally: open `http://localhost:3000/signin`, submit an email and read the
magic link in Mailpit (`http://localhost:8025`). Guest cookies are created by
`POST /api/guest` or `POST /v1/auth/guest`.

### Test & quality results

- unit/integration: **122 passed** (API 30, UI 23, auth 18, pricing 15, config 14, db 6, web 8, worker 4, AI 4); two Docker-only PostgreSQL tests are skipped locally.
- Auth flow: Auth.js core + Drizzle adapter + PGlite exercised CSRF, email sign-in, magic-link callback, user/session creation and API session resolution.
- coverage: API **96.8% lines**, auth **90.9%**, db **86.7%**, web **93.3%**, all above the 80% domain threshold; UI 99.0% and config 91.2%.
- types/lint/format: `pnpm typecheck`, `pnpm lint` and `pnpm format:check` passed.
- build: Next production build, API/worker tsup bundles and Python compile check passed.
- e2e: **12 passed** (landing/sign-in, health, axe and 360/768/1280 overflow on desktop + mobile).
- runtime smoke: built web/API health endpoints returned 200; `/signin` returned 200; `/ready` returned 503 without PostgreSQL, as designed.
- Compose: `docker compose config -q` passed after adding the web auth/database runtime environment; image builds still require a Docker-enabled host.
- generated contract: `pnpm api:check` passed with the committed OpenAPI document and typed client.
- migrations: apply, down, re-apply and seed idempotence tested on PGlite; real PostgreSQL path is covered by the testcontainers job.
- CI: workflow now includes format, lint, types, OpenAPI check, tests, coverage, testcontainers PostgreSQL and build; first GitHub run remains pending a remote.

### Known issues / follow-ups

- **Docker runtime not verified in this environment.** The daemon socket is unavailable, so Compose, Mailpit delivery, Valkey and the local real-PostgreSQL path were not started here. CI/testcontainers is the verification path.
- **Full browser magic-link run not executed locally.** The Auth.js core flow is tested, but a Playwright run against Mailpit needs the Docker stack.
- **Admin 2FA is a scaffold.** Secrets are generated but not encrypted or verified; Phase 9 must add TOTP enrolment, recovery codes and enforcement tests.
- **Idempotency middleware is groundwork.** The table exists for Phase 8 order/payment mutations; no unsafe order route exists yet.
- **Contact email, social URLs, hosting and legal review remain open.** They are listed below.
- **Dependabot audit findings remain dev-only** (Storybook transitive `glob`/`minimatch`).

### Resolved decisions (2026-11-30)

1. **Brand name** — **Luma**; primary slogan “Life, in pages.”, secondary “Moments into memories.”, configurable in env and `site_settings`.
2. **Domain / canonical URL** — **https://luma.com.et**; `http://localhost:3000` remains the local default.
3. **Contact email** — not supplied yet; stays empty and hidden.
4. **Social URLs** — not supplied yet; stay empty and hidden.
5. **Payments** — manual/offline with a `ManualPaymentProvider` only; admin records 75% deposit and 25% balance receipts (ADR 0004).
6. **Hosting** — undecided between Ethio Telecom and Cloudflare; compute decision deferred to Phase 10 (ADR 0005), Cloudflare assumed for DNS/CDN/R2.
7. **Storage / CDN** — S3-compatible only; MinIO local-only, Cloudflare R2 production.
8. **Email delivery** — Resend in production, Mailpit/SMTP locally, behind `EmailProvider`.
9. **Legal copy** — owner will review locally; four clearly marked DRAFT pages; `LEGAL_REVIEW_STATUS=placeholder` with a release gate.
10. **Analytics** — none enabled; consent-aware `AnalyticsProvider` only, Cloudflare Web Analytics as a future adapter.
11. **Sentry** — DSNs empty; reporting disabled.
12. **CODEOWNERS** — `@YOUR_GITHUB_USERNAME` placeholder replaces `@photobook-team`.
13. **Repository licence** — proprietary, all rights reserved (`LICENSE`, `UNLICENSED`), private repository assumed.
14. **Redis / MinIO** — Valkey replaces Redis; MinIO is local-only and must never be used in production.

### Open questions for owner

1. **Contact email** — still not supplied; `CONTACT_EMAIL` remains empty and hidden.
2. **Social URLs** — still not supplied; all `SOCIAL_*` values remain empty and hidden.
3. **Hosting choice** — Ethio Telecom vs Cloudflare compute is deferred to Phase 10; no hosting-specific code will be written.
4. **Legal review** — owner must supply reviewed privacy, terms, cookies and imprint copy and set `LEGAL_REVIEW_STATUS=approved` before release.

---

## Changelog

- **2026-11-30** — Verified a clean copy installs and boots all four services; formatted Python with Ruff.
- **2026-11-29** — Phase 0 complete: monorepo, UI system, service skeletons, infra, typed env, logging/errors, CI, docs and quality gates.
- **2026-11-29** — Fixed Fastify 5 logger boot failure; added runtime health verification.
- **2026-11-29** — Removed `NODE_ENV` from `.env.example` so `next build` remains a production build.
- **2026-11-29** — Added Playwright smoke/a11y/responsive suite and system-Chrome channel.
- **2026-11-29** — Raised API/worker coverage with error-handler and logger-path tests.
