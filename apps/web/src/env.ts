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

const serverEnvSchema = z
  .object({
    SENTRY_DSN: z.preprocess((value) => (value === "" ? undefined : value), z.url().optional()),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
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
    DATABASE_URL: z.url(),
    AUTH_URL: z.url(),
    AUTH_SECRET: z.string().min(32),
    AUTH_TRUST_HOST: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
    GUEST_SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    EMAIL_PROVIDER: z.enum(["smtp", "resend"]).default("smtp"),
    EMAIL_FROM: z.string().min(1).default("Luma <no-reply@luma.com.et>"),
    SMTP_HOST: z.string().min(1).default("localhost"),
    SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(1025),
    RESEND_API_KEY: optionalString,
    SOCIAL_TIKTOK: optionalString,
    SOCIAL_INSTAGRAM: optionalString,
    SOCIAL_FACEBOOK: optionalString,
    SOCIAL_WHATSAPP: optionalString,
    SOCIAL_TELEGRAM: optionalString,
    SOCIAL_YOUTUBE: optionalString,
    SOCIAL_PINTEREST: optionalString,
  })
  .superRefine((value, ctx) => {
    if (value.EMAIL_PROVIDER === "resend" && !value.RESEND_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_API_KEY"],
        message: "RESEND_API_KEY is required when EMAIL_PROVIDER=resend",
      });
    }
    if (Boolean(value.GOOGLE_CLIENT_ID) !== Boolean(value.GOOGLE_CLIENT_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["GOOGLE_CLIENT_ID"],
        message: "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together",
      });
    }
  });

export const serverEnv = parseEnv(serverEnvSchema, process.env);
