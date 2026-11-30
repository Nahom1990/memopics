# Progress

> Source of truth for WHAT: [`spec.md`](../spec.md). Source of truth for ORDER:
> [`plan.md`](../plan.md). One phase at a time; stop and report at each gate.

## Status board

| Phase | Title                              | Status  | Completed  |
| ----- | ---------------------------------- | ------- | ---------- |
| 0     | Foundations & tooling              | ✅ done | 2026-11-30 |
| 1     | Data model, auth & catalog backend | ⬜      | —          |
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
- TypeScript 5.9 and ESLint 9 are pinned because `typescript-eslint` 8.x does not support TS 7 and plugin support for ESLint 10 is not complete. Upgrade is a tracked tooling change.
- Tailwind 3.4 is pinned because the spec requires one reusable preset consumed by web and Storybook; the Tailwind 4 CSS-first migration is deferred.
- Vitest 4 and `@testing-library/jest-dom` 7 are pinned together; jest-dom 8 requires Vitest 5.
- Fastify 5 rejects a pino instance in `logger`; services pass logger options and rely on Fastify-managed pino. This was caught by the live health check, not unit tests.
- `NODE_ENV` is intentionally absent from `.env.example`; loading it into `next build` produced a development build and broke static generation.
- Playwright uses the installed Chrome channel to avoid the Playwright CDN in constrained networks; CI installs Chrome explicitly.
- Redis 7 and MinIO licences are recorded as production-review items in the licence register.
- No scope from Phase 1 was started.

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
- **Production secrets and infrastructure are placeholders.** No real payment, SMTP, object storage or Sentry credentials exist.
- **README clone URL and CODEOWNERS handle are placeholders.**

### Open questions for owner

1. **Brand name** — used by `BRAND_NAME` and `NEXT_PUBLIC_BRAND_NAME` (placeholder: “PhotoBook Studio”). What is the final public name?
2. **Domain and canonical URL** — used by `SITE_DOMAIN` and `NEXT_PUBLIC_SITE_URL` (placeholder: `localhost:3000`). What is the production domain?
3. **Contact email** — used by `CONTACT_EMAIL` and `SMTP_FROM` (placeholder: `hello@example.invalid`). Which inbox should customers reach?
4. **Social URLs** — `SOCIAL_TIKTOK`, `SOCIAL_INSTAGRAM`, `SOCIAL_FACEBOOK`, `SOCIAL_WHATSAPP`, `SOCIAL_TELEGRAM`, `SOCIAL_YOUTUBE`, `SOCIAL_PINTEREST` are empty and hidden. Which accounts are live?
5. **Payment provider** — `PAYMENT_PROVIDER` and `PAYMENT_PROVIDER_SECRET` are placeholders. Which provider (and market/currency) should Phase 8 target?
6. **Hosting provider** — `HOSTING_PROVIDER` is `placeholder`. Where will web, API, worker, Postgres, Redis and object storage run?
7. **Production storage/CDN** — `S3_*` points at local MinIO. Which S3-compatible provider, buckets and CDN should production use?
8. **Email delivery provider** — `SMTP_*` points at Mailpit. Which transactional provider should production use?
9. **Legal copy and review** — `LEGAL_REVIEW_STATUS=placeholder`. Who supplies and approves privacy, terms, cookies and imprint text?
10. **Analytics provider** — no analytics dependency exists. Which privacy-respecting provider (if any) should Phase 2/10 use?
11. **Sentry DSNs** — `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN` are empty, so reporting is disabled. Which project(s) should receive events?
12. **GitHub team for CODEOWNERS** — `@photobook-team` is a placeholder. Which team/user owns reviews?
13. **Repository licence** — `UNLICENSED` is a placeholder. Which licence should the project use?
14. **Redis/MinIO production licensing** — both have terms that need legal review for a hosted offering. Confirm the production plan.

---

## Changelog

- **2026-11-30** — Verified a clean copy installs and boots all four services; formatted Python with Ruff.
- **2026-11-29** — Phase 0 complete: monorepo, UI system, service skeletons, infra, typed env, logging/errors, CI, docs and quality gates.
- **2026-11-29** — Fixed Fastify 5 logger boot failure; added runtime health verification.
- **2026-11-29** — Removed `NODE_ENV` from `.env.example` so `next build` remains a production build.
- **2026-11-29** — Added Playwright smoke/a11y/responsive suite and system-Chrome channel.
- **2026-11-29** — Raised API/worker coverage with error-handler and logger-path tests.
