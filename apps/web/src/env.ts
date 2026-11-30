import { parseEnv } from "@photobook/config/env";
import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_BRAND_NAME: z.string().min(1).default("PhotoBook Studio"),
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
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
});

const serverEnvSchema = z.object({
  SENTRY_DSN: z.preprocess((value) => (value === "" ? undefined : value), z.url().optional()),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CONTACT_EMAIL: z.email().default("hello@example.invalid"),
  SOCIAL_TIKTOK: z.string().default(""),
  SOCIAL_INSTAGRAM: z.string().default(""),
  SOCIAL_FACEBOOK: z.string().default(""),
  SOCIAL_WHATSAPP: z.string().default(""),
  SOCIAL_TELEGRAM: z.string().default(""),
  SOCIAL_YOUTUBE: z.string().default(""),
  SOCIAL_PINTEREST: z.string().default(""),
});

export const serverEnv = parseEnv(serverEnvSchema, process.env);
