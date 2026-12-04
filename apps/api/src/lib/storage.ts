import { createStorage, type S3ObjectStorage } from "@photobook/storage";

import { env } from "../env";
import { HttpError } from "./http";

let storage: S3ObjectStorage | null | undefined;

export function resolveStorage(): S3ObjectStorage | null {
  if (storage !== undefined) return storage;

  if (
    !env.S3_ENDPOINT ||
    !env.S3_ACCESS_KEY_ID ||
    !env.S3_SECRET_ACCESS_KEY ||
    !env.S3_BUCKET_ORIGINALS ||
    !env.S3_BUCKET_DERIVATIVES ||
    !env.S3_BUCKET_RENDERS
  ) {
    storage = null;
    return storage;
  }

  storage = createStorage({
    endpoint: env.S3_ENDPOINT,
    publicEndpoint: env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    originalsBucket: env.S3_BUCKET_ORIGINALS,
    derivativesBucket: env.S3_BUCKET_DERIVATIVES,
    rendersBucket: env.S3_BUCKET_RENDERS,
  });
  return storage;
}

export function requireStorage(): S3ObjectStorage {
  const value = resolveStorage();
  if (!value) {
    throw new HttpError(503, "Photo storage is not configured.");
  }
  return value;
}

export function bucketForOriginals(): string {
  if (!env.S3_BUCKET_ORIGINALS) throw new HttpError(503, "Photo storage is not configured.");
  return env.S3_BUCKET_ORIGINALS;
}

export function bucketForDerivatives(): string {
  if (!env.S3_BUCKET_DERIVATIVES) throw new HttpError(503, "Photo storage is not configured.");
  return env.S3_BUCKET_DERIVATIVES;
}
