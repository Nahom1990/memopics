# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN corepack enable && corepack prepare pnpm@12.11.2 --activate
WORKDIR /repo

FROM base AS build
ARG NEXT_PUBLIC_BRAND_NAME="Luma"
ARG NEXT_PUBLIC_BRAND_SLOGAN_PRIMARY="Life, in pages."
ARG NEXT_PUBLIC_BRAND_SLOGAN_SECONDARY="Moments into memories."
ARG NEXT_PUBLIC_SITE_URL="http://localhost:3000"
ARG NEXT_PUBLIC_API_URL="http://localhost:4000"
ARG S3_PUBLIC_ENDPOINT="http://localhost:9000"
ENV NEXT_PUBLIC_BRAND_NAME=$NEXT_PUBLIC_BRAND_NAME \
    NEXT_PUBLIC_BRAND_SLOGAN_PRIMARY=$NEXT_PUBLIC_BRAND_SLOGAN_PRIMARY \
    NEXT_PUBLIC_BRAND_SLOGAN_SECONDARY=$NEXT_PUBLIC_BRAND_SLOGAN_SECONDARY \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    S3_PUBLIC_ENDPOINT=$S3_PUBLIC_ENDPOINT
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json .env.example ./
COPY scripts/ensure-env.mjs scripts/ensure-env.mjs
COPY packages/config/package.json packages/config/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/auth/package.json packages/auth/package.json
COPY packages/pricing/package.json packages/pricing/package.json
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile --filter @photobook/web...
COPY packages/config packages/config
COPY packages/ui packages/ui
COPY packages/db packages/db
COPY packages/auth packages/auth
COPY packages/pricing packages/pricing
COPY content content
COPY apps/web apps/web
RUN pnpm --filter @photobook/web build

FROM node:22-bookworm-slim AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
RUN chown -R node:node /app
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
