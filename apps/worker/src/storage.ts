import { createStorage, type S3ObjectStorage } from "@photobook/storage";

import { workerEnv } from "./env";

let storage: S3ObjectStorage | null | undefined;

export function resolveWorkerStorage(): S3ObjectStorage | null {
  if (storage !== undefined) return storage;
  if (
    !workerEnv.S3_ENDPOINT ||
    !workerEnv.S3_ACCESS_KEY_ID ||
    !workerEnv.S3_SECRET_ACCESS_KEY ||
    !workerEnv.S3_BUCKET_ORIGINALS ||
    !workerEnv.S3_BUCKET_DERIVATIVES ||
    !workerEnv.S3_BUCKET_RENDERS
  ) {
    storage = null;
    return storage;
  }
  storage = createStorage({
    endpoint: workerEnv.S3_ENDPOINT,
    region: workerEnv.S3_REGION,
    accessKeyId: workerEnv.S3_ACCESS_KEY_ID,
    secretAccessKey: workerEnv.S3_SECRET_ACCESS_KEY,
    forcePathStyle: workerEnv.S3_FORCE_PATH_STYLE,
    originalsBucket: workerEnv.S3_BUCKET_ORIGINALS,
    derivativesBucket: workerEnv.S3_BUCKET_DERIVATIVES,
    rendersBucket: workerEnv.S3_BUCKET_RENDERS,
  });
  return storage;
}

export function requireWorkerStorage(): S3ObjectStorage {
  const value = resolveWorkerStorage();
  if (!value) throw new Error("S3 storage is not configured for the worker.");
  return value;
}

export function originalsBucket(): string {
  if (!workerEnv.S3_BUCKET_ORIGINALS) throw new Error("S3_BUCKET_ORIGINALS is required.");
  return workerEnv.S3_BUCKET_ORIGINALS;
}

export function derivativesBucket(): string {
  if (!workerEnv.S3_BUCKET_DERIVATIVES) throw new Error("S3_BUCKET_DERIVATIVES is required.");
  return workerEnv.S3_BUCKET_DERIVATIVES;
}
