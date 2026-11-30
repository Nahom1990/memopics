#!/bin/sh
set -eu

echo "Waiting for MinIO at ${MINIO_ENDPOINT}..."
until mc alias set local "${MINIO_ENDPOINT}" "${MINIO_ROOT_USER}" "${MINIO_ROOT_PASSWORD}" >/dev/null 2>&1; do
  sleep 2
done

for bucket in "${S3_BUCKET_ORIGINALS}" "${S3_BUCKET_DERIVATIVES}" "${S3_BUCKET_RENDERS}"; do
  mc mb --ignore-existing "local/${bucket}"
  mc anonymous set none "local/${bucket}"
  echo "Bucket ready (private): ${bucket}"
done

echo "MinIO buckets initialised."
