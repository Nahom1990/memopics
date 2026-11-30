import * as Sentry from "@sentry/nextjs";

/**
 * Sentry is optional. Without a DSN no SDK is initialised and no data leaves
 * the process.
 */
export function initSentry(): void {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;

  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    release: process.env.APP_VERSION,
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1,
  });
}
