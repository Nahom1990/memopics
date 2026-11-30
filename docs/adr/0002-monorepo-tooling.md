# 0002 — Monorepo, runtime and tooling baseline

- **Status:** Accepted
- **Date:** 2026-11-29
- **Deciders:** Platform engineering
- **Related:** `spec.md` §11.1, §11.2; Phase 0 tasks 0.1–0.8

## Context

Phase 0 must produce a reproducible monorepo that a new contributor can boot in under
15 minutes and that CI can verify. The repository will later hold a Next.js app, a
Fastify API, a worker, a Python AI service, shared TypeScript packages and a Storybook
design system. The ecosystem in late 2026 contains newer major versions (TypeScript 7,
ESLint 10, Tailwind 4, Vitest 5, Vite 8) that are not all mutually compatible yet.

## Decision

| Area          | Decision                                                                        |
| ------------- | ------------------------------------------------------------------------------- |
| Workspace     | pnpm 12 workspaces + Turborepo 2 (`apps/*`, `packages/*`, `services/*`)         |
| Node          | Node.js 22 LTS, pinned with `.nvmrc` and `engines`                              |
| Language      | TypeScript 5.9 strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` |
| Web           | Next.js 16 App Router, React 19, Turbopack builds                               |
| Styling       | Tailwind CSS 3.4 with a literal preset generated from `tokens.json`             |
| Components    | Radix primitives + CVA + `clsx`/`tailwind-merge`; no copied brand assets        |
| API / worker  | Fastify 5, Zod 4, pino, RFC 7807 errors, optional Sentry                        |
| AI            | FastAPI + uv, Python 3.11 in Docker/CI (local 3.14 is accepted by range)        |
| Tests         | Vitest 4 + Testing Library; Playwright 1.65 using system Chrome channel         |
| Storybook     | Storybook 10.6 with `@storybook/addon-a11y`, Vite 7                             |
| Local infra   | Docker Compose: PostgreSQL 16, Redis 7, MinIO, Mailpit                          |
| Lint / format | ESLint 9 flat config, Prettier 3, EditorConfig                                  |
| Git hygiene   | Husky + lint-staged + commitlint; Conventional Commits                          |

### Deliberate version choices

- **TypeScript 5.9, not 7.** `typescript-eslint` 8.74 declares `typescript >=4.8.4
<6.1.0`. Using TS 7 would break type-aware linting. Upgrade when the lint toolchain
  supports it.
- **ESLint 9, not 10.** The flat config and Next/React/a11y plugins are stable on 9.
  ESLint 10 is supported by `typescript-eslint` but not yet by every plugin we rely
  on; revisit in a dedicated upgrade.
- **Tailwind 3.4, not 4.** The spec requires a reusable Tailwind preset consumed by
  the web app and Storybook. Tailwind 3's JS preset is a literal fit; Tailwind 4 is
  CSS-first and would require a parallel token export plus a migration of every
  component. Deferred behind a future ADR.
- **Vitest 4, not 5.** Vitest 4 is the conservative line for the Storybook 10/Vite 7
  combination and `@testing-library/jest-dom` 7. Vitest 5 is tracked for a later
  tooling upgrade.
- **`@testing-library/jest-dom` 7, not 8.** Version 8 requires Vitest 5; version 7
  supports Vitest 4.
- **Fastify logger options, not a pino instance.** Fastify 5 rejects a pino instance
  in `logger` (`FST_ERR_LOG_INVALID_LOGGER_CONFIG`). We pass logger options so
  Fastify owns the logger and redaction stays configured. Use `loggerInstance` only
  if a custom instance is genuinely required.
- **System Chrome for Playwright.** The config uses `channel: "chrome"` so CI and
  constrained networks do not depend on the Playwright CDN. CI installs Chrome
  explicitly.

## Consequences

- One lockfile, one Node version and one command (`pnpm dev`) for the whole stack.
- Shared types and UI cannot drift between apps.
- The design system is the single source of visual truth (`tokens.json` → Tailwind).
- Newer major versions are intentionally deferred; each upgrade needs an ADR and a
  green quality gate.
- Python is a separate toolchain but is still orchestrated by pnpm/Turbo scripts.

## Alternatives considered

- **Separate repositories:** rejected for Phase 0 because shared types, tokens and
  contracts would require publishing and version choreography before the product
  exists.
- **Nx instead of Turborepo:** viable, but heavier for this size; Turbo's task graph
  and caching are enough.
- **Tailwind 4 now:** rejected to avoid mixing CSS-first config with the existing
  component class strategy during foundations.
- **npm/yarn workspaces:** pnpm's strict node_modules and workspace filtering are a
  better fit for the multi-app, multi-package layout.
