import { parseEnv } from "@photobook/config/env";
import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_BRAND_NAME: z.string().min(1).default("Luma"),
  NEXT_PUBLIC_BRAND_SLOGAN_PRIMARY: z.string().min(1).default("Life, in pages."),
  NEXT_PUBLIC_BRAND_SLOGAN_SECONDARY: z.string().min(1).default("Moments into memories."),
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_API_URL: z.url().default("http://localhost:4000"),
  NEXT_PUBLIC_SENTRY_DSN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url().optional(),
  ),
});

/**
 * Values safe to ship to the browser. Every NEXT_PUBLIC_* reference must be
 * statically readable by Next.js so it can be inlined at build time.
 */
export const publicEnv = parseEnv(publicEnvSchema, {
  NEXT_PUBLIC_BRAND_NAME: process.env.NEXT_PUBLIC_BRAND_NAME,
  NEXT_PUBLIC_BRAND_SLOGAN_PRIMARY: process.env.NEXT_PUBLIC_BRAND_SLOGAN_PRIMARY,
  NEXT_PUBLIC_BRAND_SLOGAN_SECONDARY: process.env.NEXT_PUBLIC_BRAND_SLOGAN_SECONDARY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
});

const optionalString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().min(1).optional(),
);

const optionalEmail = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.email().optional(),
);

const serverEnvSchema = z.object({
  SENTRY_DSN: z.preprocess((value) => (value === "" ? undefined : value), z.url().optional()),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  SITE_DOMAIN: z.string().min(1).default("luma.com.et"),
  SITE_CANONICAL_URL: z.url().default("https://luma.com.et"),
  CURRENCY: z
    .string()
    .regex(/^[A-Z]{3}$/, "CURRENCY must be a three-letter ISO 4217 code")
    .default("ETB"),
  DEFAULT_LOCALE: z.string().min(2).default("en-ET"),
  LEGAL_REVIEW_STATUS: z.enum(["placeholder", "approved"]).default("placeholder"),
  ANALYTICS_PROVIDER: z.enum(["none"]).default("none"),
  CONTACT_EMAIL: optionalEmail,
  SOCIAL_TIKTOK: optionalString,
  SOCIAL_INSTAGRAM: optionalString,
  SOCIAL_FACEBOOK: optionalString,
  SOCIAL_WHATSAPP: optionalString,
  SOCIAL_TELEGRAM: optionalString,
  SOCIAL_YOUTUBE: optionalString,
  SOCIAL_PINTEREST: optionalString,
});

export const serverEnv = parseEnv(serverEnvSchema, process.env);
