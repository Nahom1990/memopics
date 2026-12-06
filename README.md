# Luma

A production-minded photo book platform: a warm storefront, a manual editor, Smart
creation, proofing and print-ready output. This repository is currently at **Phase 5
— editor advanced features & mobile** (complete). Smart creation (Phase 6), print
rendering (Phase 7) and ordering (Phase 8) arrive in later phases.

> Brand, slogans, domain, currency and locale are configuration. Contact email,
> social URLs, compute hosting and legal review remain owner-dependent; see
> [Open questions](#environment-and-owner-placeholders).

## Stack

| Layer        | Choice                                                          |
| ------------ | --------------------------------------------------------------- |
| Runtime      | Node.js 22 LTS (`.nvmrc`, `engines`), pnpm 12, Turborepo 2      |
| Web          | Next.js 16 App Router, React 19, Tailwind CSS 3.4               |
| UI           | Radix primitives, CVA, design tokens in `packages/ui`           |
| API / worker | Fastify 5, Zod 4, pino, RFC 7807 errors, optional Sentry        |
| AI service   | FastAPI, Python 3.11 (Docker/CI), uv                            |
| Data / infra | PostgreSQL 16, Valkey, MinIO (local), Mailpit via Compose       |
| Auth         | Auth.js (email magic link + optional Google OAuth)              |
| Data access  | Drizzle ORM + versioned SQL migrations, UUIDv7 ids              |
| Quality      | TypeScript 5.9 strict, ESLint 9, Prettier, Vitest 4, Playwright |
| Storybook    | Storybook 10 + `@storybook/addon-a11y`                          |

Architecture and tooling decisions are recorded in [`docs/adr/`](docs/adr/).

## Repository layout

```text
apps/
  web/          Next.js storefront, editor, public share pages, Auth.js routes
  api/          Fastify catalog/content/session/document/share/event API
  worker/       Background image pipeline + /health
packages/
  config/       Strict tsconfig presets, ESLint config, typed env, logger
  ui/           Design tokens, Tailwind preset, Radix components, Storybook
  db/           Drizzle schema, migrations and seed loader
  auth/         Auth helpers: roles, guest claim, sessions, email providers
  api-client/   Generated typed OpenAPI client
  document/     Versioned document model, commands, adjustments, crop and pre-flight
  layout/       Layout library and theme data
  pricing/      Money helpers, manual payment domain and quote engine (Phase 8)
services/
  ai/           FastAPI service + /health
content/        Versioned seed catalog, site copy, FAQ and legal drafts
docs/           Progress, ADRs, backlog, licences, runbooks
infra/          Dockerfiles and MinIO bootstrap
scripts/        Dev orchestration, health check, env bootstrap, seed, art, launch gate
tests/e2e/      Playwright smoke, accessibility and responsive checks
tests/e2e-phase5/  Editor, mobile, pre-flight, preview/share and performance suites
```

## Quick start (under 15 minutes)

### Prerequisites

- Node.js 22 LTS (`nvm use` reads `.nvmrc`)
- pnpm 12 (`corepack enable` is enough; `packageManager` pins the version)
- Docker with Compose v2 for local Postgres, Valkey, MinIO and Mailpit
- Optional: `uv` for running the AI service without Docker
- Optional: Google Chrome for Playwright (`channel: "chrome"`)

### Install and run

```bash
git clone <repository-url> memopics
cd memopics
corepack enable
pnpm install          # also creates .env from .env.example
pnpm dev              # infra + migrations/seed + AI + web + API + worker
```

Then:

| Service       | URL                                      |
| ------------- | ---------------------------------------- |
| Web           | http://localhost:3000                    |
| Web health    | http://localhost:3000/api/health         |
| Sign in       | http://localhost:3000/signin             |
| API docs      | http://localhost:4000/docs               |
| OpenAPI       | http://localhost:4000/openapi.json       |
| API health    | http://localhost:4000/health             |
| Worker health | http://localhost:4100/health             |
| AI health     | http://localhost:8000/health             |
| Mailpit       | http://localhost:8025                    |
| MinIO console | http://localhost:9001                    |
| Storybook     | http://localhost:6006 (`pnpm storybook`) |

Verify everything:

```bash
pnpm health           # checks web, API, worker and AI
pnpm test:e2e         # Playwright checks (desktop + mobile)
```

If Docker is not running, `pnpm dev` still starts the Node apps and, when `uv` is
available, the AI service. Start only the Node apps with:

```bash
pnpm dev:apps
```

## Common commands

| Command                | What it does                                              |
| ---------------------- | --------------------------------------------------------- |
| `pnpm dev`             | Infra, migrations, seed, AI, web, API and worker          |
| `pnpm dev:apps`        | Web, API and worker only                                  |
| `pnpm infra:up`        | Postgres, Valkey, MinIO, Mailpit                          |
| `pnpm infra:down`      | Stop local infra                                          |
| `pnpm infra:reset`     | Stop infra and delete volumes (destructive)               |
| `pnpm db:migrate`      | Apply pending SQL migrations                              |
| `pnpm db:rollback`     | Roll back one migration                                   |
| `pnpm db:seed`         | Idempotently load catalog and site content                |
| `pnpm api:openapi`     | Regenerate OpenAPI document and typed client              |
| `pnpm api:check`       | Fail if generated API artifacts are stale                 |
| `pnpm test:postgres`   | Real PostgreSQL 16 via testcontainers (Docker required)   |
| `pnpm health`          | Probe all four health endpoints                           |
| `pnpm lint`            | ESLint across the monorepo                                |
| `pnpm typecheck`       | TypeScript + Python mypy                                  |
| `pnpm test`            | Vitest + pytest                                           |
| `pnpm test:coverage`   | Coverage with thresholds (domain code ≥ 80%)              |
| `pnpm build`           | Next production build, tsup bundles, Python compile check |
| `pnpm build:storybook` | Static Storybook with a11y addon                          |
| `pnpm test:e2e`        | Playwright e2e, axe, responsive and visual checks         |
| `pnpm lighthouse`      | Production Lighthouse CI budgets                          |
| `pnpm images:optimize` | Regenerate WebP catalog derivatives with `sharp`          |
| `pnpm format`          | Prettier write                                            |
| `pnpm format:check`    | Prettier check (CI gate)                                  |
| `pnpm secrets:scan`    | gitleaks against the working tree (Docker required)       |
| `make check`           | Format, lint, typecheck, test and build                   |

## Phase 1 backend

The catalog is seeded from `content/catalog.json`: five parent groups, eight gift
recipient subgroups, five data-driven travel countries, 13 series plus Custom, and
31 published templates (at least two per series) with original SVG placeholder art.
Prices are stored as integer ETB minor units (santim) and formatted with `Intl`.

Key endpoints:

- `GET /v1/catalog/groups` — nested groups and subgroups with template counts.
- `GET /v1/catalog/series` — series with published template counts.
- `GET /v1/catalog/templates?group=travel&series=...&q=...` — keyset pagination.
- `GET /v1/catalog/templates/:slug` — detail, groups and placeholder metadata.
- `GET /v1/content`, `/v1/content/faq`, `/v1/content/about`, `/v1/content/settings`.
- `GET /v1/auth/session`, `POST /v1/auth/guest`, `POST /v1/auth/guest/claim`.
- `GET /v1/admin/whoami` and `/v1/auth/admin-check` — RBAC + admin 2FA policy.
- `/health`, `/ready`, `/openapi.json`, `/docs` (non-production).

Auth.js runs in the web app. Email magic links use Mailpit locally and Resend in
production via `EmailProvider`; Google OAuth is enabled only when both Google
credentials are set. Guest sessions are opaque, HttpOnly cookies stored as SHA-256
hashes, and are claimed once after sign-in.

## Phase 2 storefront

The public site is API-driven and uses no hard-coded catalog data. Prices are
integer santim formatted as ETB (`en-ET`); the UI never displays USD.

Routes:

- `/` — hero, how-it-works, collections, filter bar and template grid.
- `/?group=travel&sub=travel-by-country` — URL-synced, shareable filters. The
  initial HTML is server-rendered; client changes are instant and keep the URL in
  sync.
- `/templates/[slug]` — gallery, description, sizes, bindings, paper/pages and
  price-from. Detail pages are ISR with `generateStaticParams`.
- `/faq` and `/about` — API-sourced copy, native accessible accordion and JSON-LD.
- `/legal/*` — visible drafts marked “Draft, not yet legally reviewed”.
- `/start?template=…` — product configurator reached from every “Start my design” CTA.

Storefront details:

- Copy is i18n-ready through next-intl with a fixed English locale and no
  locale-prefixed routes.
- Fraunces, Manrope, Noto Sans Ethiopic and Noto Serif Ethiopic are self-hosted OFL
  variable fonts with `font-display: swap`.
- Catalog art is original and served as responsive WebP through `/_next/image`.
- Empty contact email and social URLs stay hidden; the footer works with none or all
  socials configured.
- CSP, production-only HSTS, frame/referrer/permissions headers and no inline
  secrets.
- Screenshots at 360, 768 and 1280 px live in
  [`docs/screenshots/phase-2/`](docs/screenshots/phase-2/).

### Phase 2 quality evidence

- unit/integration: **129 passed**, 2 Docker-only PostgreSQL tests skipped locally.
- Playwright: **45 passed, 1 skipped** across desktop and mobile Chrome.
- axe: **0 serious/critical** violations on Home, detail, FAQ, About and legal.
- Lighthouse: Home Performance **0.92**, Accessibility **1.0**, SEO **1.0**,
  LCP **1.6 s**, CLS **0**, initial JS **162,987 B**; all budgets pass.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm
test:coverage`, `pnpm api:check` and `pnpm build` pass.

## Phase 3 projects and uploads

Routes:

- `/start?template=…` — size, binding, cover and page count with data-driven
  validation and plain-language reasons for impossible combinations.
- `/projects/[id]/upload` — incremental batches, drag/drop, picker, mobile
  camera roll, paste, per-file progress, pause/resume, cancel, retry and remove.
  Continue unlocks at 20 `ready`/`warning` photos.
- `/projects/[id]/mode` — manual path plus a visible, disabled Smart path marked
  “Coming soon”.
- `/projects/[id]/editor` — desktop editor and real `< 768 px` touch editor:
  adjustments/crop, layouts, text/shapes/stickers, pre-flight, named history,
  shortcuts, onboarding, accent colours, preview and share controls.
- `/share/[token]` — opt-in, expiring read-only preview link (no originals or GPS).
- `/projects` — guest/user drafts with thumbnail, template, photo count, last
  edit, resume and delete.
- `GET /v1/projects/:id/events` — authenticated SSE snapshots with client
  polling fallback and reconnect.

Uploads go directly from the browser to private S3-compatible storage with
presigned multipart URLs. The API signs exact parts, verifies completion with
`ListParts`, and enqueues an idempotent BullMQ image job. The worker verifies
magic bytes, handles HEIC, orientation, EXIF/GPS capture (GPS never exposed),
image-bomb limits, sRGB derivatives, pHash/duplicate flags, blur/exposure and
per-size DPI. Architecture details are in ADRs
[0008](docs/adr/0008-signed-storage-urls.md)–[0011](docs/adr/0011-photo-queue.md);
the abuse model is in
[`docs/security/upload-threat-model.md`](docs/security/upload-threat-model.md).

Local storage uses MinIO. Point `S3_PUBLIC_ENDPOINT` at the browser-reachable
origin (`http://localhost:9000` outside Docker) while containers use
`http://minio:9000`. Bucket creation is in
`infra/minio/create-buckets.sh`; buckets stay private.

Phase 3 evidence:

- full `pnpm test`: **172 passed, 3 skipped**; the skips are Docker-only integration suites that run with `pnpm test:postgres`.
- storefront Playwright against the production build: **45 passed, 1 skipped**.
- Phase 3 Playwright: **7 passed** — 5+15 batches and counter, failed upload/retry,
  refresh resume, offline/online, 360 px keyboard flow, guest claim and delete
  cleanup, and axe checks.
- Browser flow: 20 real JPEGs reached `warning`/ready, thumbnails and worker
  derivatives generated, no console errors.
- Postgres + MinIO + Valkey testcontainers: DB migrations **1 passed**, API
  upload/IDOR integration **2 passed**.
- 50 concurrent local small uploads: end-to-end upload p95 **1.55 s**, all 50
  processed in **7.7 s** (`scripts/upload-load.mjs`).
- `pnpm api:check`, typecheck, lint and the full test suite pass; storefront
  Lighthouse budgets are unchanged and pass: Home **0.99** performance, LCP
  **1.6 s**, CLS **0**, initial JS **163,650 B**; accessibility and SEO **1.0**
  on all storefront pages. DevTools throttling is the gate; Lantern/simulate
  reports a noisier simulated LCP (**3.5–4.1 s** on Home and detail) and is
  recorded only for comparison.
- Screenshots at 360/768/1280 px:
  [`docs/screenshots/phase-3/`](docs/screenshots/phase-3/).

## Environment and owner placeholders

`.env.example` is the documented local template. `pnpm install` copies it to `.env`
if missing; `.env` is gitignored. Every app validates its environment with Zod and
fails fast with variable names and messages only (never values).

Resolved: Luma brand/slogans, `luma.com.et`, ETB/en-ET, manual payments,
S3-compatible storage (MinIO local/R2 production), Resend email, no analytics,
proprietary licence, Valkey and `@YOUR_GITHUB_USERNAME` in CODEOWNERS.

Still owner-dependent (see
[`docs/progress.md`](docs/progress.md#open-questions-for-owner)):

- contact email and social URLs — intentionally empty and hidden;
- compute hosting (deferred to Phase 10; Cloudflare assumed for DNS/CDN/R2);
- legal review of privacy, terms, cookies and imprint drafts.

## Quality gates

The Phase 2 gate is:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:coverage
pnpm test:postgres   # Docker-enabled host/CI
pnpm api:check
pnpm build
pnpm build:storybook
pnpm test:e2e
pnpm lighthouse
pnpm health
```

Additional guarantees:

- strict TypeScript (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`);
- accessible Radix components with axe tests and Storybook a11y panel;
- RFC 7807 problem details, request ids and pino redaction in the API;
- security headers in the web app and helmet/CORS allow-list in the API;
- no secrets committed; gitleaks runs in CI and locally via Docker;
- CI: format, lint, typecheck, generated OpenAPI check, unit/integration,
  coverage, build with API-backed prerender, Storybook, Playwright/axe, Lighthouse
  budgets, testcontainers PostgreSQL, Docker builds, CodeQL, dependency audit and
  gitleaks.

## Troubleshooting

**Magic-link email does not arrive locally.** Open Mailpit at http://localhost:8025.
If Mailpit is not running, Auth.js still starts but cannot deliver email; use
`pnpm infra:up` on a Docker host.

**`pnpm dev` says the Docker socket is unavailable.** Start Docker Desktop or the
daemon (`sudo systemctl start docker`), or use `pnpm dev:apps` and run the AI service
with `uv`. Compose configuration can still be validated with
`docker compose config -q`.

**Playwright cannot download browsers.** The config uses the installed Chrome channel
(`channel: "chrome"`), so `google-chrome`/`chromium` must be available. In CI,
`pnpm exec playwright install --with-deps chrome` installs it.

**Next build warns about a non-standard `NODE_ENV`.** Do not put `NODE_ENV` in
`.env`; Next.js and the API set their own defaults. Production containers set
`NODE_ENV=production` explicitly.

**Port already in use.** Web is `3000`, API `4000`, worker `4100`, AI `8000`,
Postgres `5432`, Valkey `6379`, MinIO `9000/9001`, Mailpit `1025/8025`, Storybook
`6006`. Stop the conflicting process or change the corresponding variable.

## Documentation

- [`spec.md`](spec.md) — product and technical specification (source of truth for WHAT)
- [`plan.md`](plan.md) — phase order and acceptance criteria (source of truth for ORDER)
- [`docs/progress.md`](docs/progress.md) — status board, Phase 0–5 evidence, open questions
- [`docs/adr/0001-record-architecture-decisions.md`](docs/adr/0001-record-architecture-decisions.md)
- [`docs/adr/0002-monorepo-tooling.md`](docs/adr/0002-monorepo-tooling.md)
- [`docs/adr/0003-owner-decisions.md`](docs/adr/0003-owner-decisions.md)
- [`docs/adr/0004-manual-payments.md`](docs/adr/0004-manual-payments.md)
- [`docs/adr/0005-hosting-deferral.md`](docs/adr/0005-hosting-deferral.md)
- [`docs/adr/0006-phase-1-data-auth-api.md`](docs/adr/0006-phase-1-data-auth-api.md)
- [`docs/adr/0017-adjustment-pipeline.md`](docs/adr/0017-adjustment-pipeline.md) — adjustment rendering parity
- [`docs/adr/0018-preflight-engine.md`](docs/adr/0018-preflight-engine.md) — shared pre-flight engine
- [`docs/adr/0019-preview-and-page-turn.md`](docs/adr/0019-preview-and-page-turn.md) — preview and page turn
- [`docs/adr/0020-share-link-security.md`](docs/adr/0020-share-link-security.md) — share-link security
- [`docs/adr/0021-mobile-canvas-memory.md`](docs/adr/0021-mobile-canvas-memory.md) — mobile canvas memory
- [`docs/product-events.md`](docs/product-events.md) — first-party event schema and retention
- [`docs/backlog.md`](docs/backlog.md) — deliberately deferred ideas
- [`docs/licenses.md`](docs/licenses.md) — dependency and asset licence register
- [`docs/runbooks/observability.md`](docs/runbooks/observability.md) — logs, request ids, errors

## Licence

The repository is proprietary and all rights reserved (`UNLICENSED`, private). See
[`LICENSE`](LICENSE). Third-party dependency licences are recorded in
[`docs/licenses.md`](docs/licenses.md).
