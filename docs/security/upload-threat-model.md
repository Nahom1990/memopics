# Upload and image pipeline threat model

- **Scope:** Phase 3 project creation, resumable uploads, image processing, private derivatives, live progress.
- **Status:** Reviewed for Phase 3
- **Related:** ADR 0008, ADR 0009, ADR 0010, ADR 0011

## Assets and actors

| Asset                        | Why it matters                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Original photographs         | Private customer content; may contain faces, children, documents, location metadata or other sensitive data.              |
| GPS and EXIF metadata        | Can reveal home, school or travel patterns. It must never be returned in API responses or embedded in public derivatives. |
| Derivative images            | Private previews; a leaked URL reveals the photo while it is valid.                                                       |
| Presigned upload URLs        | Allow writes to a private bucket for one exact object part until expiry.                                                  |
| Project/photo identifiers    | Used for authorization. Leaking one must not grant access.                                                                |
| Storage credentials          | Full bucket access. Never sent to the browser.                                                                            |
| Worker logs and DLQ payloads | Must not include secrets, cookies, presigned URLs or raw EXIF.                                                            |

Actors: signed-in customers, guest sessions that may later be claimed, designers
and admins with explicit override rights, unauthenticated attackers, malicious
customers, compromised browsers/extensions, and operators.

## Trust boundaries

1. Browser → API: untrusted input, cookies, guest token, idempotency keys.
2. Browser → object storage: direct multipart `PUT` with a presigned URL.
3. API → PostgreSQL and Valkey: trusted service network.
4. API/worker → MinIO/R2/S3: private credentials, server network.
5. Worker → decoded image data: hostile parser input.
6. API → browser: signed derivative URLs and SSE snapshots.

## Threats and mitigations

### Broken object-level authorization (IDOR)

**Threat:** A user changes a project, photo, upload or SSE id and reads or
deletes another person's content. Guest sessions are especially easy to guess or
reuse in shared browsers.

**Mitigations:** Every project/upload/photo route resolves the current user or
guest session and checks ownership through one project-access helper. The
helper allows owner user, linked claimed user, matching guest session, and
explicit designer/admin override only. Unauthorized resources return `404`, not
`403`, to avoid existence leaks. Upload sessions and photos are always loaded
through the project. The signed derivative URL is only returned after the same
check. Tests cover cross-user and cross-guest project, upload and photo access.

**Residual risk:** A stolen browser cookie is equivalent to the session until
expiry. Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production.

### Malicious or spoofed file content

**Threat:** A file with a trusted extension contains an executable, polyglot,
wrong image type or truncated data; the pipeline crashes or stores active
content.

**Mitigations:** The declared MIME type is only a hint. The worker checks magic
bytes, detects the real image type, rejects mismatches and truncated files, and
stores only normalized JPEG/WebP derivatives with image content types. Upload
object keys are generated UUIDs with a controlled extension; original filenames
are metadata only. Originals are private and never served inline as HTML.
Responses use `X-Content-Type-Options: nosniff`. The security headers on the web
app block object embedding.

**Residual risk:** Image decoders can have zero-days. Keep `sharp`, libvips and
`heic-convert` patched and run the worker with memory/CPU limits.

### Image bombs and resource exhaustion

**Threat:** A valid but enormous image (pixel bomb, decompression bomb, many
frames) exhausts memory or CPU and affects other uploads.

**Mitigations:** `sharp` runs with `limitInputPixels` and memory limits; the
pipeline rejects too-large pixel dimensions before full decode. File size,
photo count and part size are capped by data-driven rules. The worker has a
processing timeout, bounded concurrency, BullMQ lock duration and a reaper that
marks stuck `processing` photos failed. API and storage requests are separately
rate limited. Upload sessions expire, and a sweep aborts abandoned multipart
uploads.

**Residual risk:** A cluster-wide memory pressure event is still possible;
operate the worker with container memory limits and alerting.

### Quota and count abuse

**Threat:** A guest or customer creates unlimited projects or uploads to exhaust
storage, database rows or queue capacity.

**Mitigations:** Configurable limits apply to projects per owner, bytes per
owner, files per project, file size, part count and upload-session lifetime.
Guest sessions are scoped to one browser session and are claimed on sign-in.
Rate limits apply to upload init and part signing, and idempotency keys prevent
duplicate retries from creating new sessions. Cleanup removes abandoned
sessions and old guest drafts.

### Presigned URL abuse

**Threat:** An attacker obtains a URL, changes the key, content type or size, or
reuses it after the intended upload; a URL appears in logs or analytics.

**Mitigations:** Presign the exact bucket, key, S3 upload id, part number,
content length and expiry. Do not sign wildcards or arbitrary headers. Keep
URLs short-lived and return them only to the authorized owner. No analytics
are enabled. Do not log query strings, authorization headers or presigned
URLs; the logger redacts secrets. ETags are verified server-side with
`ListParts`. A completed upload cannot be resurrected by a stale part URL once
the multipart upload is complete/aborted, and keys are never reused.

**Residual risk:** Leaked URLs are usable until expiry. Support staff must not
paste them into tickets; the API can issue a fresh URL instead.

### Content sniffing and active content

**Threat:** A browser sniffs a stored file as HTML or script when a signed URL
is opened.

**Mitigations:** Buckets are private; derivative objects are images with image
content types. The web app’s CSP restricts scripts, objects, frames and
connections to known origins. Signed GET responses should keep
`Content-Disposition` inline only for validated image types. Original uploads
are never rendered directly.

### GPS and EXIF disclosure

**Threat:** GPS, device serial numbers or free-text EXIF comments leak through
API responses, thumbnails, logs, analytics or a public image.

**Mitigations:** Capture EXIF only in the worker, persist GPS in a private
column that is never included in `photoSummary` or SSE payloads, and strip
metadata when creating derivatives. Tests assert API/SSE payloads do not expose
GPS fields. Do not log EXIF. Do not send uploads to third-party analytics or an
AI service; face boxes are nullable and the AI service is deferred.

**Residual risk:** Operators with direct database access can read stored GPS.
Document retention and access policy before Phase 9.

### Refresh, reconnect and duplicate jobs

**Threat:** A refresh or retry creates duplicate photos/derivatives, or a
disconnect leaves a stuck upload/processing state.

**Mitigations:** Creation and upload init require idempotency keys. Upload
completion uses server-side `ListParts`; the worker pipeline is idempotent.
IndexedDB records resume the same session. SSE reconnects and falls back to
polling. The reaper closes stuck processing, and cleanup aborts expired S3
multipart uploads. Near-duplicate hashes only flag; they never delete content.

### Cross-site request forgery and CORS

**Threat:** A third-party site triggers project creation, deletion or upload
signing using the customer’s cookies.

**Mitigations:** API CORS allows only configured origins with credentials.
Mutating routes require JSON content types and normal browser preflight for
cross-origin requests. Cookies use `SameSite=Lax`; no state-changing GET routes
exist. Presigned upload URLs are single-purpose and expire. The browser origin
is included in `connect-src` only for the storage host, not arbitrary origins.

### Guest claim abuse

**Threat:** Signing in claims a guest session that does not belong to the user,
or a leaked guest cookie exposes a draft.

**Mitigations:** Claim requires an authenticated user and reads the guest
cookie from the same browser session; it attaches only the matching unclaimed
guest session. Repeated claim is idempotent. Guest projects are `404` from other
guest sessions. Claimed drafts remain private to the user.

### Secrets in logs, errors and client bundles

**Threat:** Storage keys, cookies, tokens or stack traces leak to logs or the
browser.

**Mitigations:** Only server-side env holds S3 credentials and database/queue
URLs. The browser receives the public API URL and storage endpoint only.
Structured logging redacts cookies/auth/query secrets and logs identifiers, not
URLs. RFC 7807 errors return safe messages without stack traces. Worker DLQ
payloads carry ids and failure reasons, not bytes or credentials.

### Malware scanning

**Threat:** A malicious image intended for another service is stored and
processed, or an infected file is distributed.

**Mitigations:** Magic-byte validation, private buckets and image reprocessing
reduce exposure. An optional ClamAV integration sits behind a default-off
feature flag. It must not block the normal launch path until the owner enables
it and the malware-response runbook exists.

## Verification checklist

- [x] IDOR tests for project, photo and upload signing across users and guests.
- [x] Presigned part URL scoped to key, content length and part; no checksum
      query headers that browsers cannot satisfy.
- [x] Signed upload/derivative response fields and GPS fields checked in tests.
- [x] Worker fixture suite: normal JPEG, rotated EXIF, HEIC, huge pixels,
      truncated/corrupt, wrong extension, tiny image, near-duplicate pair.
- [x] Upload limits and state machine unit tests.
- [x] Playwright failure/retry, refresh resume, offline/online, guest claim and
      deletion cleanup.
- [x] Local MinIO CORS and private-bucket setup documented in `docs/progress.md`.
- [ ] Enable and test ClamAV before turning the feature flag on.
- [ ] Add production WAF/rate-limit alerting and object-lifecycle policy review.

## Open questions

1. Should GPS be discarded after capture rather than retained privately? The
   spec currently asks to store it privately and never expose it. Retention and
   deletion policy need owner/legal confirmation.
2. Which CDN signing scheme will production use (signed cookies vs. signed
   URLs) if a CDN is added?
3. Does the future AI provider receive derivatives or originals, and under what
   data-processing agreement? This must be decided before Phase 6.
4. Should ClamAV be mandatory for public launch or remain opt-in?
