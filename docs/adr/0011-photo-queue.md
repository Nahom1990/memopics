# 0011 — Photo processing queue structure

- **Status:** Accepted
- **Date:** 2026-12-04
- **Deciders:** Platform engineering
- **Related:** ADR 0006, ADR 0010, `spec.md` §6, `plan.md` Phase 3

## Context

Image verification, EXIF handling, derivative generation, hashing and DPI
analysis are CPU- and memory-intensive. They must not block API responses, must
be retryable, must not silently leave photos in `processing`, and must not
lose failed work.

## Decision

- Use BullMQ on Valkey, with the existing `VALKEY_URL` configuration.
- Run a dedicated worker app with these queues:
  - `luma-photo` for the idempotent photo pipeline.
  - `luma-cleanup` for project/file purge and the retention sweep.
  - `luma-photo-dlq` as the dead-letter queue for failed photo jobs.
- Set photo concurrency and the image timeout from worker environment
  configuration. Jobs are retryable and idempotent; a repeat produces the same
  derivatives and metadata.
- Give the worker lock a duration longer than the image timeout. If the process
  dies, BullMQ can recover stalled work.
- On failure, set the photo state to `failed` with a human-readable reason, log
  the error with secrets redacted, and copy the job payload plus failure reason
  to the DLQ.
- Run a periodic reaper/sweep. It marks photos stuck in `processing` past the
  configured threshold as failed with a retry message, aborts expired multipart
  uploads, removes abandoned upload rows and purges old guest drafts or deleted
  projects.
- On project deletion, mark the project deleted and enqueue a cleanup job. If
  the queue is unavailable, purge inline so data is not left indefinitely.
- Keep the API and worker storage operations behind `@photobook/storage`; the
  queue itself only carries identifiers and small metadata.

## Consequences

- Upload completion returns before processing finishes; the UI learns the
  result through SSE/polling.
- The worker can be scaled independently of the API, with a shared Valkey and
  database.
- Delivery is at-least-once, so every pipeline step must tolerate a duplicate
  run. The reaper and DLQ provide explicit recovery instead of relying on a
  stuck job being noticed by a customer.
