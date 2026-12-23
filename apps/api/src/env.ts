import { baseServerEnvSchema, optionalString, optionalUrl, parseEnv } from "@photobook/config/env";
import { z } from "zod";

export const envSchema = baseServerEnvSchema
  .extend({
    HOST: z.string().min(1).default("0.0.0.0"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    TRUST_PROXY: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    CORS_ORIGINS: z
      .string()
      .default("http://localhost:3000")
      .transform((value) =>
        value
          .split(",")
          .map((origin) => origin.trim())
          .filter((origin) => origin.length > 0),
      ),
    DATABASE_URL: optionalUrl,
    VALKEY_URL: optionalUrl,
    AUTH_SECRET: z.string().min(32).optional(),
    AUTH_URL: z.url().default("http://localhost:3000"),
    DEFAULT_LOCALE: z.string().min(2).default("en-ET"),
    EMAIL_PROVIDER: z.enum(["smtp", "resend"]).default("smtp"),
    EMAIL_FROM: z.string().min(1).default("Luma <no-reply@luma.com.et>"),
    SMTP_HOST: z.string().min(1).default("localhost"),
    SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(1025),
    RESEND_API_KEY: optionalString,
    ADMIN_SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(720).default(30),
    ADMIN_SESSION_MAX_HOURS: z.coerce.number().int().min(1).max(72).default(8),
    DESIGNER_SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
    DESIGNER_SESSION_MAX_HOURS: z.coerce.number().int().min(1).max(168).default(12),
    ADMIN_2FA_STEP_UP_MINUTES: z.coerce.number().int().min(1).max(120).default(10),
    ADMIN_INVITATION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
    ADMIN_SETUP_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
    TWO_FACTOR_ISSUER: z.string().min(1).max(60).default("Luma"),
    AUTH_LOCKOUT_THRESHOLD: z.coerce.number().int().min(3).max(20).default(5),
    AUTH_LOCKOUT_BASE_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
    GUEST_SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    PROJECT_MAX_PER_OWNER: z.coerce.number().int().min(1).max(10_000).default(50),
    PROJECT_MAX_STORAGE_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .default(10 * 1024 * 1024 * 1024),
    UPLOAD_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    UPLOAD_URL_EXPIRY_SECONDS: z.coerce.number().int().min(60).max(43_200).default(3600),
    ASSET_MAX_PHOTO_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .default(50 * 1024 * 1024),
    ASSET_MAX_SVG_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .default(2 * 1024 * 1024),
    ASSET_LIBRARY_QUOTA_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .default(10 * 1024 * 1024 * 1024),
    ASSET_SIGNED_URL_EXPIRY_SECONDS: z.coerce.number().int().min(60).max(86_400).default(3600),
    ASSET_URL_IMPORT_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    S3_ENDPOINT: optionalUrl,
    S3_PUBLIC_ENDPOINT: optionalUrl,
    S3_REGION: z.string().min(1).default("us-east-1"),
    S3_ACCESS_KEY_ID: optionalString,
    S3_SECRET_ACCESS_KEY: optionalString,
    S3_BUCKET_ORIGINALS: optionalString,
    S3_BUCKET_DERIVATIVES: optionalString,
    S3_BUCKET_RENDERS: optionalString,
    S3_FORCE_PATH_STYLE: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
    PUBLIC_WEB_URL: optionalUrl,
    SHARE_LINKS_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    SHARE_LINK_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    EVENT_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(365),
    RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100_000).default(120),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === "production" && !value.AUTH_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["AUTH_SECRET"],
        message: "AUTH_SECRET is required in production.",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export const env = parseEnv(envSchema);

/** Fail closed when a route needs to encrypt or hash 2FA material. */
export function authSecret(): string {
  if (!env.AUTH_SECRET) {
    throw new Error("AUTH_SECRET is required for two-factor authentication.");
  }
  return env.AUTH_SECRET;
}
