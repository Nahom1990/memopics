import { baseServerEnvSchema, optionalString, optionalUrl, parseEnv } from "@photobook/config/env";
import { z } from "zod";

export const workerEnvSchema = baseServerEnvSchema.extend({
  HOST: z.string().min(1).default("0.0.0.0"),
  WORKER_PORT: z.coerce.number().int().min(1).max(65_535).default(4100),
  DATABASE_URL: optionalUrl,
  VALKEY_URL: optionalUrl,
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
