# Licence register

> This is an engineering record, not legal advice. The owner reviews all
> licences before public distribution.

## Repository licence

**Proprietary, all rights reserved.** `package.json` declares `UNLICENSED` and the
root `LICENSE` contains the proprietary notice. The repository is assumed to be
private. No public distribution or sublicensing is permitted without written
permission. See ADR 0003.

## Asset policy

- No third-party branding, logos, marketing imagery or icon sets are copied into this
  repository.
- The favicon and all UI icons are original SVG paths authored for this project.
- Fonts are self-hosted variable TTFs under `apps/web/src/fonts/` and use
  `font-display: swap` through `next/font/local`. Licence texts are recorded in
  `docs/font-licenses/`.
- Phase 1 catalog placeholder imagery is original abstract SVG art generated in this
  repository (`apps/web/public/templates`). It contains no third-party photography.
- The storefront serves WebP derivatives of that original art. Derivatives are
  generated in-repo with `sharp`; no third-party imagery is introduced.
- Do not add an asset without a licence entry.

## Key dependencies

| Dependency                          | Licence            | Notes                                        |
| ----------------------------------- | ------------------ | -------------------------------------------- |
| Next.js, React, React DOM           | MIT                | Web runtime                                  |
| Auth.js / NextAuth                  | ISC                | Email magic link + optional Google OAuth     |
| Drizzle ORM / Drizzle Kit           | Apache-2.0         | Typed SQL schema and migrations              |
| PostgreSQL                          | PostgreSQL licence | Local/production database                    |
| `pg` (node-postgres)                | MIT                | PostgreSQL driver                            |
| Tailwind CSS, PostCSS, Autoprefixer | MIT                | Styling pipeline                             |
| next-intl                           | MIT                | Storefront copy and locale plumbing          |
| sharp                               | Apache-2.0         | WebP derivative generation                   |
| Lighthouse CI (`@lhci/cli`)         | Apache-2.0         | Performance budgets                          |
| Radix UI primitives                 | MIT                | Accessible component behaviour               |
| class-variance-authority, clsx      | MIT                | Component variants / class merging           |
| tailwind-merge                      | MIT                | Class conflict resolution                    |
| Fastify and official plugins        | MIT                | API and worker HTTP layer                    |
| Zod                                 | MIT                | Runtime validation                           |
| pino, pino-pretty                   | MIT                | Structured logging                           |
| openapi-fetch / openapi-typescript  | MIT                | Typed API client generation                  |
| Nodemailer                          | MIT-0              | SMTP/Mailpit email adapter                   |
| Resend SDK                          | MIT                | Production email adapter (optional)          |
| Sentry SDKs                         | MIT                | Optional error reporting                     |
| Vitest, Vite, Testing Library       | MIT                | Tests and tooling                            |
| Playwright                          | Apache-2.0         | E2E tests                                    |
| axe-core, @axe-core/playwright      | MPL-2.0            | Accessibility checks                         |
| Storybook                           | MIT                | Component workshop                           |
| Turborepo                           | MPL-2.0            | Task orchestration                           |
| pnpm                                | MIT                | Package manager                              |
| TypeScript, ESLint, Prettier        | Apache-2.0 / MIT   | Language and quality tooling                 |
| FastAPI, Uvicorn, Pydantic          | MIT                | AI service                                   |
| Python                              | PSF-2.0            | Runtime                                      |
| Valkey                              | BSD-3-Clause       | Local cache/queue (Redis-compatible)         |
| MinIO                               | AGPL-3.0           | **Local development only**, never production |
| Mailpit                             | MIT                | Local SMTP/UI                                |
| Docker images used in Compose       | Various            | Pin and review before production             |

## Font licences

All four font families are self-hosted variable TTFs under the SIL Open Font
License 1.1. The complete licence texts are committed alongside this register.

| Font file                        | Family              | Licence | Licence text                                   |
| -------------------------------- | ------------------- | ------- | ---------------------------------------------- |
| `Fraunces-Variable.ttf`          | Fraunces            | OFL-1.1 | `docs/font-licenses/OFL-fraunces.txt`          |
| `Manrope-Variable.ttf`           | Manrope             | OFL-1.1 | `docs/font-licenses/OFL-manrope.txt`           |
| `NotoSansEthiopic-Variable.ttf`  | Noto Sans Ethiopic  | OFL-1.1 | `docs/font-licenses/OFL-notosansethiopic.txt`  |
| `NotoSerifEthiopic-Variable.ttf` | Noto Serif Ethiopic | OFL-1.1 | `docs/font-licenses/OFL-notoserifethiopic.txt` |

The Ethiopic families provide the Amharic/Ge’ez fallback path. The generated
`next/font/local` fallback family is used only for metric adjustment and is not a
separate licensed asset.

## Production infrastructure notes

- **Valkey** replaces Redis 7 in Compose, docs and config. It speaks the Redis
  protocol, so `redis://` URLs and BullMQ remain compatible. Valkey's BSD-3-Clause
  licence is recorded as the production choice.
- **MinIO is local development only.** It must never be used in production. Production
  object storage is S3-compatible, with Cloudflare R2 assumed per ADR 0003; buckets
  are private and accessed with short-lived signed URLs.
- **Resend** is the production transactional email provider (free tier). Local
  development uses Mailpit over SMTP. The adapter boundary is `EmailProvider`.
- **Compute hosting** is deferred to Phase 10 (ADR 0005); Cloudflare is assumed for
  DNS/CDN.
- **Manual payments** mean no payment-provider SDK or secret is present. See ADR 0004.

## Dev-only notes

- `gitleaks` runs via a Docker image; it is not vendored.
- The Playwright browser is not vendored; CI installs Chrome.
- The proprietary `LICENSE` does not override the licences of third-party
  dependencies.
