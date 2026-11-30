# Luma

A production-minded photo book platform: a warm storefront, a manual editor, Smart
creation, proofing and print-ready output. This repository is currently at **Phase 1
— data model, auth and catalog backend**. Storefront and editor flows arrive in later
phases.

> Brand, slogans, domain, currency and locale are configuration. Contact email,
> social URLs, compute hosting and legal review remain owner-dependent; see
> [Open questions](#owner-decisions-and-placeholders).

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
  web/          Next.js storefront shell + /api/health
  api/          Fastify HTTP API skeleton + /health and /ready
  worker/       Background worker skeleton + /health
packages/
  config/       Strict tsconfig presets, ESLint config, typed env, logger
  ui/           Design tokens, Tailwind preset, Radix components, Storybook
  db/           Drizzle schema, migrations and seed loader
  auth/         Auth helpers: roles, guest claim, sessions, email providers
  api-client/   Generated typed OpenAPI client
  document/     Placeholder for the versioned document model (Phase 4)
  layout/       Placeholder for the layout library (Phase 4/6)
  pricing/      Money helpers, manual payment domain and quote engine (Phase 8)
services/
  ai/           FastAPI service + /health
content/        Seed content and copy (Phase 1+)
docs/           Progress, ADRs, backlog, licences, runbooks
infra/          Dockerfiles and MinIO bootstrap
scripts/        Dev orchestration, health check, env bootstrap, seed, launch gate
tests/e2e/      Playwright smoke, accessibility and responsive checks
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
| API health    | http://localhost:4000/health             |
| Worker health | http://localhost:4100/health             |
| AI health     | http://localhost:8000/health             |
| Mailpit       | http://localhost:8025                    |
| MinIO console | http://localhost:9001                    |
| Storybook     | http://localhost:6006 (`pnpm storybook`) |

Verify everything:

```bash
pnpm health           # checks web, API, worker and AI
pnpm test:e2e         # 12 Playwright checks (desktop + mobile)
```

If Docker is not running, `pnpm dev` still starts the Node apps and, when `uv` is
available, the AI service. Start only the Node apps with:

```bash
pnpm dev:apps
```

## Common commands

| Command                | What it does                                              |
| ---------------------- | --------------------------------------------------------- |
| `pnpm dev`             | Infra (Docker), AI (uv/Docker), web, API and worker       |
| `pnpm dev:apps`        | Web, API and worker only                                  |
| `pnpm infra:up`        | Postgres, Valkey, MinIO, Mailpit                          |
| `pnpm infra:down`      | Stop local infra                                          |
| `pnpm infra:reset`     | Stop infra and delete volumes (destructive)               |
| `pnpm health`          | Probe all four health endpoints                           |
| `pnpm lint`            | ESLint across the monorepo                                |
| `pnpm typecheck`       | TypeScript + Python mypy                                  |
| `pnpm test`            | Vitest + pytest                                           |
| `pnpm test:coverage`   | Coverage with thresholds                                  |
| `pnpm build`           | Next production build, tsup bundles, Python compile check |
| `pnpm build:storybook` | Static Storybook with a11y addon                          |
| `pnpm test:e2e`        | Playwright smoke, axe and responsive checks               |
| `pnpm format`          | Prettier write                                            |
| `pnpm format:check`    | Prettier check (CI gate)                                  |
| `pnpm secrets:scan`    | gitleaks against the working tree (Docker required)       |
| `make check`           | Format, lint, typecheck, test and build                   |

## Environment and owner placeholders

`.env.example` is the documented local template. `pnpm install` copies it to `.env`
if missing; `.env` is gitignored. Every app validates its environment with Zod and
fails fast with variable names and messages only (never values).

Placeholders that require owner decisions:

- brand name and domain;
- payment provider and credentials;
- hosting provider;
- legal copy, privacy policy and terms review;
- contact email and social URLs;
- email delivery provider (Mailpit is local-only);
- analytics provider;
- production object storage and CDN;
- Sentry DSNs;
- GitHub team handle for `CODEOWNERS`;
- repository licence.

These are listed in [`docs/progress.md`](docs/progress.md#open-questions-for-owner).

## Quality gates

The Phase 0 gate is:

```bash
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

Additional guarantees:

- strict TypeScript (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`);
- accessible Radix components with axe tests and Storybook a11y panel;
- RFC 7807 problem details, request ids and pino redaction in the API;
- security headers in the web app and helmet/CORS allow-list in the API;
- no secrets committed; gitleaks runs in CI and locally via Docker;
- CI: lint, typecheck, unit, build, Docker builds, CodeQL, dependency audit, gitleaks
  and Playwright on desktop + mobile viewports.

## Troubleshooting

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
- [`docs/progress.md`](docs/progress.md) — status board, Phase 0 evidence, open questions
- [`docs/adr/0001-record-architecture-decisions.md`](docs/adr/0001-record-architecture-decisions.md)
- [`docs/adr/0002-monorepo-tooling.md`](docs/adr/0002-monorepo-tooling.md)
- [`docs/adr/0003-owner-decisions.md`](docs/adr/0003-owner-decisions.md)
- [`docs/adr/0004-manual-payments.md`](docs/adr/0004-manual-payments.md)
- [`docs/adr/0005-hosting-deferral.md`](docs/adr/0005-hosting-deferral.md)
- [`docs/backlog.md`](docs/backlog.md) — deliberately deferred ideas
- [`docs/licenses.md`](docs/licenses.md) — dependency and asset licence register
- [`docs/runbooks/observability.md`](docs/runbooks/observability.md) — logs, request ids, errors

## Licence

The repository is proprietary and all rights reserved (`UNLICENSED`, private). See
[`LICENSE`](LICENSE). Third-party dependency licences are recorded in
[`docs/licenses.md`](docs/licenses.md).
