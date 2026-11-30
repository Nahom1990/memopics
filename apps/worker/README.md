# @photobook/worker

Background worker skeleton. Phase 0 exposes only a health endpoint on port 4100.

Phase 3 adds BullMQ image-pipeline jobs (validation, HEIC conversion, derivatives,
hashes, EXIF, DPI), retries, DLQ and graceful queue shutdown. Phase 7 adds render
jobs. All jobs will be idempotent and emit structured logs with job/request ids.
