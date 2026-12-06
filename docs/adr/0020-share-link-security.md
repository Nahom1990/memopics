# 0020 — Read-only share links are revocable capability tokens

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** Platform engineering
- **Related:** ADR 0008, ADR 0012, ADR 0019, `spec.md` §6.7, `plan.md` Phase 5 task 5.4

## Context

A customer may want to show a read-only book to family without giving them an
account. The link must be unguessable, expiring, revocable and safe to crawl,
and must never become a path to originals or location data. It is behind a
feature flag by default.

## Decision

- Generate 32 random bytes encoded as base64url. Return the token once at
  creation; store only its SHA-256 hash and a short display prefix. The database
  cannot reconstruct a live token.
- Links expire after `SHARE_LINK_TTL_DAYS` (default 30, bounded 1–90) and can be
  revoked immediately. Revocation is recorded with `revoked_at`; the public
  route checks revocation and expiry on every request.
- Public route: `GET /v1/share/:token` and web route `/share/[token]`. Both send
  `no-store`; the web page sets `robots: noindex, nofollow` and `no-referrer`.
  The API also sends `x-robots-tag`.
- Return only a sanitised document plus preview-derivative photo URLs. Strip
  original/edit keys, EXIF, GPS, face boxes and project milestones. Projects are
  loaded through the same ownership check as editor routes; a link cannot be
  used to read another project's document.
- Rate-limit creation and public resolution. The feature flag
  `SHARE_LINKS_ENABLED` defaults off; with it off both routes return 404.
- Tests cover active links, revocation, expiry, project IDOR, no-original
  payloads, disabled flag and missing documents.

## Consequences

- A leaked link is a bearer capability until revoked or expired. The UI shows
  the token prefix, creation time and expiry so users can manage it.
- Hashing means a database dump cannot be replayed as a set of live links.
- The share page deliberately has no editing, originals, downloads or metadata
  endpoints. Those are separate future features with their own authorization.
