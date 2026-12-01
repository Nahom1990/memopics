# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN corepack enable && corepack prepare pnpm@12.11.2 --activate
WORKDIR /repo

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY scripts/ensure-env.mjs scripts/ensure-env.mjs
COPY packages/config/package.json packages/config/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/auth/package.json packages/auth/package.json
COPY packages/pricing/package.json packages/pricing/package.json
COPY apps/api/package.json apps/api/package.json
RUN pnpm install --frozen-lockfile --filter @photobook/api...
COPY packages/config packages/config
COPY packages/db packages/db
COPY packages/auth packages/auth
COPY packages/pricing packages/pricing
COPY apps/api apps/api
RUN pnpm --filter @photobook/api build

FROM node:22-bookworm-slim AS runner
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY --from=build /repo/apps/api/package.json ./apps/api/package.json
RUN chown -R node:node /repo
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/index.js"]
