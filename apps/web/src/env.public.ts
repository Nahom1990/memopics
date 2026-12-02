/**
 * Values safe to ship to the browser. Every NEXT_PUBLIC_* reference must be
 * statically readable by Next.js so it can be inlined at build time. This file
 * deliberately avoids runtime schema libraries so it can be imported by client
 * components without pulling validation code into the browser bundle.
 */
export const publicEnv = {
  NEXT_PUBLIC_BRAND_NAME: process.env.NEXT_PUBLIC_BRAND_NAME || "Luma",
  NEXT_PUBLIC_BRAND_SLOGAN_PRIMARY:
    process.env.NEXT_PUBLIC_BRAND_SLOGAN_PRIMARY || "Life, in pages.",
  NEXT_PUBLIC_BRAND_SLOGAN_SECONDARY:
    process.env.NEXT_PUBLIC_BRAND_SLOGAN_SECONDARY || "Moments into memories.",
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000",
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN || undefined,
} as const;
