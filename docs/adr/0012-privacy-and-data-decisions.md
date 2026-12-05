# 0012 — Privacy and data decisions

- **Status:** Accepted
- **Date:** 2026-12-04
- **Deciders:** Product owner, platform engineering
- **Related:** ADR 0003, ADR 0008, ADR 0010, ADR 0011, `spec.md` §7, §9

## Context

Phase 3 deliberately left several privacy and data-handling questions open:
GPS retention, CDN signing, malware scanning, AI inputs and upload limits. The
owner has now answered them. These answers govern the editor and the future
Smart creation service; they do not expand the Phase 3 scope retroactively.

## Decision

### GPS

- Store any retained GPS coordinates privately. They are never included in a
  project, photo, document, derivative or proof API response.
- Use coordinates only for Smart creation place grouping. Never use them for
  display, matching against a public service or analytics.
- Delete GPS with the project. Also delete retained coordinates a configurable
  number of days after delivery; the default is **30 days**.
- Offer a per-project opt-out from retaining GPS. Opting out must not prevent
  manual or Smart creation from working.

### CDN

- Cloudflare will sit in front of Cloudflare R2 in production.
- For now, serve derivatives through direct short-lived signed storage URLs.
  Do not make a bucket public or introduce a CDN-specific branch in the editor.
- Decide the production CDN signing scheme in Phase 10. Keep the storage
  abstraction able to issue signed URLs from the same authorization boundary.

### Malware scanning

- ClamAV is opt-in after launch. The upload scanner feature flag stays off by
  default.
- Revisit the operational policy, scanning capacity and malware-response
  runbook in Phase 10. Do not promise scanning in customer copy while the flag
  is off.

### AI data

- Smart creation receives derived working images only: thumbnails, previews or
  edit derivatives. It must never receive originals.
- Use in-house models only. Do not send customer photos, metadata or extracted
  text to third-party model providers.
- Keep LLM text suggestions off. Template text, deterministic captions and
  non-AI fallbacks remain the supported paths.

### Upload limits

- Keep **50 MB per file**, **600 photos per project**, and a **20-photo
  minimum** to continue. These remain configurable server-side defaults rather
  than hard-coded UI limits.

## Consequences

- The worker and any future AI service need a clear metadata boundary: GPS may
  be read internally for grouping but must be stripped from every response.
- Retention cleanup needs project, delivery-date and GPS-opt-out inputs.
- The editor and Smart creation can use private derivatives without changing
  the signed-URL model.
- Phase 10 must revisit CDN signing and ClamAV before production launch.
