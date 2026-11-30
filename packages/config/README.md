# @photobook/config

Shared tooling configuration for the monorepo:

- `tsconfig/` — strict base, Node, Next.js and React library TypeScript presets.
- `eslint/` — flat ESLint configuration shared by every workspace.
- `src/env.ts` — typed environment validation helpers built on Zod.
- `src/logger.ts` — pino logger factory, redaction defaults and request-id helpers.

Consumers import source files directly; bundlers (Next.js, tsup) compile them. This
keeps the package dependency-free at runtime apart from `zod` and `pino`.
