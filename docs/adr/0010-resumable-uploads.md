# 0010 — Resumable direct-to-storage uploads

- **Status:** Accepted
- **Date:** 2026-12-04
- **Deciders:** Platform engineering
- **Related:** ADR 0008, `spec.md` §6, `plan.md` Phase 3

## Context

Customers upload many large photos from phones on slow or interrupted
connections. All-or-nothing uploads, proxying files through the API, or holding
every file in memory would fail the mobile-first requirement. Uploads must
survive a refresh, browser restart and temporary loss of connectivity.

## Decision

- Use S3 multipart uploads directly from the browser. The API creates the
  upload session, signs exact parts and completes or aborts it; the browser
  sends bytes to storage.
- Keep the application `uploadId` as the database upload-session UUID. The S3
  multipart upload ID is stored privately as `s3_upload_id` and is never sent
  to the browser.
- Use roughly 5–8 MB parts (default 6 MB), three concurrent files and
  three concurrent parts per file. Small files use a single part.
- Implement the transfer with `XMLHttpRequest` so upload progress is available
  without a dependency. Retry transient init/sign/complete calls and failed
  parts with exponential backoff, capped delay and bounded jitter.
- Persist each pending file blob and upload metadata in IndexedDB before the
  network starts. On load, re-list incomplete server uploads, match them to
  IndexedDB records and resume from the server's uploaded-part list.
- Do not require the client to persist every ETag. The complete endpoint uses
  server-side `ListParts` and works after a refresh.
- Pause/resume is local and reversible; cancel aborts the multipart upload and
  removes the local record. A missing local blob is shown as an interrupted
  task that must be re-added.
- Keep upload copy, limits, part sizing and retry policy in
  `@photobook/projects` so the API and UI enforce the same data-driven rules.
- Store generated storage keys from project/photo UUIDs only. Original
  filenames are metadata, never part of the object key.

## Consequences

- The API is not a file proxy and can remain small while phones upload large
  files.
- Browser storage can be blocked or cleared; resume is best-effort and the
  server reaper still removes abandoned multipart uploads.
- Credentials and presigned URLs must be scoped tightly, as described in ADR
  0008, because the bucket receives direct writes.
