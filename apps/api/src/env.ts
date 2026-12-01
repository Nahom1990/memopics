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
  S3_ENDPOINT: optionalUrl,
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
});

export type Env = z.infer<typeof envSchema>;

export const env = parseEnv(envSchema);
