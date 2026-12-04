import { baseServerEnvSchema, optionalString, optionalUrl, parseEnv } from "@photobook/config/env";
import { z } from "zod";

export const workerEnvSchema = baseServerEnvSchema.extend({
  HOST: z.string().min(1).default("0.0.0.0"),
  WORKER_PORT: z.coerce.number().int().min(1).max(65_535).default(4100),
  DATABASE_URL: optionalUrl,
  VALKEY_URL: optionalUrl,
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  IMAGE_MAX_PIXELS: z.coerce.number().int().min(1_000_000).default(100_000_000),
  IMAGE_MAX_DIMENSION: z.coerce.number().int().min(1_000).default(30_000),
  IMAGE_MEMORY_MB: z.coerce.number().int().min(64).max(4096).default(512),
  IMAGE_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(600_000).default(120_000),
  PHOTO_REAPER_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  GUEST_DRAFT_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  ABANDONED_UPLOAD_HOURS: z.coerce.number().int().min(1).max(168).default(24),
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

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export const workerEnv = parseEnv(workerEnvSchema);
