# Licence register

> This is an engineering record, not legal advice. The owner must choose the
> repository licence and review all licences before public distribution.

## Repository licence

**Status: PLACEHOLDER.** `package.json` currently declares `UNLICENSED`. The owner
must choose a licence (for example proprietary, MIT or Apache-2.0) and update this
file, `package.json` and any NOTICE requirements.

## Asset policy

- No third-party branding, logos, marketing imagery or icon sets are copied into this
  repository.
- The favicon and all UI icons are original SVG paths authored for this project.
- Fonts use system stacks for Phase 0. Self-hosted fonts added later must have a
  recorded licence and a `font-display` strategy.
- Placeholder catalog imagery is not included. Phase 1 must use original or licensed
  assets and record the source, licence and attribution here.
- Do not add an asset without a licence entry.

## Key dependencies

| Dependency                          | Licence            | Notes                                      |
| ----------------------------------- | ------------------ | ------------------------------------------ |
| Next.js, React, React DOM           | MIT                | Web runtime                                |
| Tailwind CSS, PostCSS, Autoprefixer | MIT                | Styling pipeline                           |
| Radix UI primitives                 | MIT                | Accessible component behaviour             |
| class-variance-authority, clsx      | MIT                | Component variants / class merging         |
| tailwind-merge                      | MIT                | Class conflict resolution                  |
| Fastify and official plugins        | MIT                | API and worker HTTP layer                  |
| Zod                                 | MIT                | Runtime validation                         |
| pino, pino-pretty                   | MIT                | Structured logging                         |
| Sentry SDKs                         | MIT                | Optional error reporting                   |
| Vitest, Vite, Testing Library       | MIT                | Tests and tooling                          |
| Playwright                          | Apache-2.0         | E2E tests                                  |
| axe-core, @axe-core/playwright      | MPL-2.0            | Accessibility checks                       |
| Storybook                           | MIT                | Component workshop                         |
| Turborepo                           | MPL-2.0            | Task orchestration                         |
| pnpm                                | MIT                | Package manager                            |
| TypeScript, ESLint, Prettier        | Apache-2.0 / MIT   | Language and quality tooling               |
| FastAPI, Uvicorn, Pydantic          | MIT                | AI service                                 |
| Python                              | PSF-2.0            | Runtime                                    |
| PostgreSQL                          | PostgreSQL licence | Local/production database                  |
| Redis 7                             | RSALv2 / SSPLv1    | Local dev image; review for production use |
| MinIO                               | AGPL-3.0           | Local S3-compatible storage                |
| Mailpit                             | MIT                | Local SMTP/UI                              |
| Docker images used in Compose       | Various            | Pin and review before production           |

## Dev-only notes

- `gitleaks` runs via a Docker image; it is not vendored.
- The Playwright browser is not vendored; CI installs Chrome.
- Redis 7 licensing changed from BSD; do not assume it can be redistributed. Confirm
  the production hosting arrangement before launch.
- MinIO's AGPL terms may affect a distributed offering; confirm with the owner/legal
  before production.
