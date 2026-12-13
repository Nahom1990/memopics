import { parseEnv } from "@photobook/config/env";
import { z } from "zod";

export { publicEnv } from "./env.public";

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
    API_INTERNAL_URL: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.url().optional(),
    ),
    ASSET_URL_IMPORT_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    DATABASE_URL: z.url(),
    AUTH_URL: z.url(),
    AUTH_SECRET: z.string().min(32),
    AUTH_TRUST_HOST: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
    GUEST_SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    ADMIN_SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(720).default(30),
    ADMIN_SESSION_MAX_HOURS: z.coerce.number().int().min(1).max(72).default(8),
    DESIGNER_SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
    DESIGNER_SESSION_MAX_HOURS: z.coerce.number().int().min(1).max(168).default(12),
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
