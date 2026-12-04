# 0008 — Signed storage URLs

- **Status:** Accepted
- **Date:** 2026-12-04
- **Deciders:** Platform engineering
- **Related:** ADR 0006, `spec.md` §6, `plan.md` Phase 3

## Context

Photos are private customer content. Browsers upload originals directly to
S3-compatible storage and display derivatives from the same private buckets.
The API and worker must not proxy uploads or image bytes through the Node
process. The implementation must work with local MinIO and production R2/S3
without vendor-specific branches.

## Decision

- Keep the `luma-originals`, `luma-derivatives` and `luma-renders` buckets
  private. No anonymous read or list access is granted.
- Use S3 Signature V4 presigned URLs through the single `@photobook/storage`
  abstraction. Storage credentials never reach the browser.
- Sign upload parts for the exact bucket, project/photo object key,
  `uploadId`, part number, byte length and expiry. `content-length` is part of
  the signed headers, so a URL cannot be reused for a different object or
  file size. Part URLs default to one hour.
- Do not depend on the client returning ETags. On completion the API calls
  `ListParts` with the stored S3 multipart upload ID and completes with the
  authoritative part list.
- Sign derivative `GET` URLs only after an authorization check on the project
  or photo. Thumbnail and preview URLs are short-lived and returned as part of
  the authorized project/photo response.
- Support separate `S3_ENDPOINT` and `S3_PUBLIC_ENDPOINT` values. The former is
  used by the API/worker inside the container network; the latter is signed
  into browser URLs. Outside local Docker they are normally the same value.
- Allow the browser storage origin in the web app `connect-src` and `img-src`
  content-security-policy entries.
- If a CDN is introduced, use CDN-signed URLs or signed cookies issued from
  the same authorization boundary. Never make a bucket public to enable a CDN.

## Consequences

- Storage is never a public trust boundary; leaked URLs expire and cannot be
  widened to another key.
- The API must stay available to issue part and derivative URLs, but image and
  upload bytes do not flow through it.
- Local development needs a browser-reachable MinIO endpoint
  (`S3_PUBLIC_ENDPOINT=http://localhost:9000`) while containers use
  `http://minio:9000`.
- The signed-URL scheme is covered by upload/threat-model tests and short
  expiries rather than by long-lived application tokens.
