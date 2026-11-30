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
COPY apps/worker/package.json apps/worker/package.json
RUN pnpm install --frozen-lockfile --filter @photobook/worker...
COPY packages/config packages/config
COPY apps/worker apps/worker
RUN pnpm --filter @photobook/worker build

FROM node:22-bookworm-slim AS runner
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/apps/worker/node_modules ./apps/worker/node_modules
COPY --from=build /repo/apps/worker/dist ./apps/worker/dist
COPY --from=build /repo/apps/worker/package.json ./apps/worker/package.json
RUN chown -R node:node /repo
USER node
EXPOSE 4100
CMD ["node", "apps/worker/dist/index.js"]
