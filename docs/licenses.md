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
- Fonts are self-hosted. The four original families are variable TTFs under
  `apps/web/src/fonts/` and use `font-display: swap` through `next/font/local`.
  The editor font library adds 44 WOFF2 files under `apps/web/public/fonts/editor/`.
  They are subset by script (Latin or Ethiopic), lazy-loaded with `font-display:
swap`, and injected only from the lazily loaded editor shell so the storefront
  downloads no editor font files. Licence texts for the original four are recorded
  in `docs/font-licenses/`; every editor font is recorded in the table below.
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
| fast-check                          | MIT                | Property-based pricing tests                 |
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

The editor offers 48 families in six style groups: Serif, Sans, Display,
Handwriting, Monospace and Ethiopic. Ten families cover Ge’ez/Amharic; eight are
independent Ethiopic designs and two are Noto Ethiopic families already used by
the storefront. The editor records the chosen family and, when Ge’ez is typed in a
Latin-only family, an explicit `fontFallbackFamily` in the Document so Phase 7 can
resolve the same faces.

All files are self-hosted. The four original families are variable TTFs loaded
through `next/font/local`. The other 44 are WOFF2 files in
`apps/web/public/fonts/editor/`, subset by script for Latin or Ethiopic. No font
file is requested by the storefront; `<EditorFontFaces />` is mounted only inside
the lazily loaded editor shell.

| Family              | Licence                   | Source                                                           |
| ------------------- | ------------------------- | ---------------------------------------------------------------- |
| Fraunces            | SIL Open Font License 1.1 | https://github.com/undercasetype/Fraunces                        |
| Manrope             | SIL Open Font License 1.1 | https://github.com/sharanda/manrope                              |
| Playfair Display    | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/playfair-display   |
| Lora                | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/lora               |
| Libre Baskerville   | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/libre-baskerville  |
| Crimson Pro         | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/crimson-pro        |
| EB Garamond         | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/eb-garamond        |
| Cormorant Garamond  | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/cormorant-garamond |
| Source Serif 4      | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/source-serif-4     |
| Merriweather        | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/merriweather       |
| Inter               | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/inter              |
| Work Sans           | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/work-sans          |
| DM Sans             | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/dm-sans            |
| Plus Jakarta Sans   | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/plus-jakarta-sans  |
| Montserrat          | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/montserrat         |
| Raleway             | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/raleway            |
| Nunito Sans         | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/nunito-sans        |
| Archivo             | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/archivo            |
| Bebas Neue          | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/bebas-neue         |
| Oswald              | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/oswald             |
| Anton               | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/anton              |
| Abril Fatface       | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/abril-fatface      |
| Righteous           | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/righteous          |
| Archivo Black       | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/archivo-black      |
| DM Serif Display    | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/dm-serif-display   |
| Caveat              | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/caveat             |
| Dancing Script      | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/dancing-script     |
| Pacifico            | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/pacifico           |
| Great Vibes         | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/great-vibes        |
| Satisfy             | Apache License 2.0        | https://github.com/google/fonts/tree/main/apache/satisfy         |
| Kalam               | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/kalam              |
| Parisienne          | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/parisienne         |
| IBM Plex Mono       | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/ibm-plex-mono      |
| JetBrains Mono      | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/jetbrains-mono     |
| Space Mono          | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/space-mono         |
| Courier Prime       | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/courier-prime      |
| Special Elite       | Apache License 2.0        | https://github.com/google/fonts/tree/main/apache/special-elite   |
| Cutive Mono         | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/cutive-mono        |
| Noto Sans Ethiopic  | SIL Open Font License 1.1 | https://github.com/notofonts/ethiopic                            |
| Noto Serif Ethiopic | SIL Open Font License 1.1 | https://github.com/notofonts/ethiopic                            |
| Abyssinica SIL      | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/abyssinicasil      |
| Brana               | SIL Open Font License 1.1 | https://github.com/raeytype/brana                                |
| Hibur Mono          | SIL Open Font License 1.1 | https://github.com/typehabesha/hiburmono                         |
| Ethiopia Jiret      | SIL Open Font License 1.1 | https://github.com/raeytype/waldba-font-collection               |
| Ethiopic Hiwua      | SIL Open Font License 1.1 | https://github.com/raeytype/waldba-font-collection               |
| Ethiopic Yebse      | SIL Open Font License 1.1 | https://github.com/raeytype/waldba-font-collection               |
| Ethiopic Zelan      | SIL Open Font License 1.1 | https://github.com/raeytype/waldba-font-collection               |
| Ethiopic Wookianos  | SIL Open Font License 1.1 | https://github.com/raeytype/waldba-font-collection               |

The complete OFL-1.1 and Apache-2.0 texts are available from each source URL. The
owner reviews all licences before public distribution; this table is an
engineering record, not legal advice.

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

## Template starter artwork (Phase 5B)

The three polished starters added in Phase 5B use original placeholders authored
for this repository. No third-party photography is included.

| Template                        | Artwork family                      | Files                                                                    | Licence                   |
| ------------------------------- | ----------------------------------- | ------------------------------------------------------------------------ | ------------------------- |
| Wanderlight — Travel Journal    | Original Luma travel illustrations  | `apps/web/public/templates/italy-in-pages.*`, `travel-by-country-hero.*` | Proprietary, studio-owned |
| Little Days — Baby's First Year | Original Luma baby illustrations    | `apps/web/public/templates/baby-first-year.*`, `baby-hero.*`             | Proprietary, studio-owned |
| Ever After — Wedding Story      | Original Luma wedding illustrations | `apps/web/public/templates/wedding-celebration.*`, `honeymoon-hero.*`    | Proprietary, studio-owned |

The SVGs and WebP derivatives are generated from the same original source and
carry no embedded third-party marks.

### Runtime asset registry

Templates may link assets through the admin **Assets** registry. Each record
must store a licence, licence URL where applicable, attribution and a
**public-use** flag. Publishing refuses linked assets that are unlicensed,
non-public or inactive. Registering an SVG runs sanitisation first. The registry
does not replace this document: if an asset is not original or openly licensed,
record its source and terms here before enabling public use.

Amharic starter copy uses the Ethiopic-capable font pairing in the template
theme (`Noto Serif Ethiopic` / `Noto Sans Ethiopic`; see the font table above).
