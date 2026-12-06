import { baseServerEnvSchema, optionalString, optionalUrl, parseEnv } from "@photobook/config/env";
import { z } from "zod";

export const envSchema = baseServerEnvSchema.extend({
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
  DEFAULT_LOCALE: z.string().min(2).default("en-ET"),
  GUEST_SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  PROJECT_MAX_PER_OWNER: z.coerce.number().int().min(1).max(10_000).default(50),
  PROJECT_MAX_STORAGE_BYTES: z.coerce
    .number()
    .int()
    .min(1)
    .default(10 * 1024 * 1024 * 1024),
  UPLOAD_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  UPLOAD_URL_EXPIRY_SECONDS: z.coerce.number().int().min(60).max(43_200).default(3600),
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
});

export type Env = z.infer<typeof envSchema>;

export const env = parseEnv(envSchema);
