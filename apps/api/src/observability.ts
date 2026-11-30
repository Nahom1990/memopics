import * as Sentry from "@sentry/node";

import type { Env } from "./env";

export function initSentry(env: Env): boolean {
  if (!env.SENTRY_DSN) return false;

  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    release: env.APP_VERSION,
    tracesSampleRate: env.NODE_ENV === "production" ? 0.1 : 1,
  });

  return true;
}

export function captureException(error: unknown): void {
  Sentry.captureException(error);
}
