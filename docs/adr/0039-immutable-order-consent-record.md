# 0039 — Immutable per-order consent record

- **Status:** Accepted (Phase 8B gap 0.2)
- **Decision:** Checkout submits the privacy-notice text version and privacy page
  version shown to the customer. The server compares both against current
  `site_settings.orderConsent` and rejects stale versions (`422
consent_version_mismatch`). In the order transaction it stores an immutable
  `order_consents` row containing the wording, both versions, order id, shown
  timestamp, a keyed SHA-256 IP hash and a truncated user-agent summary. A DB
  trigger rejects updates/deletes.
- **Why:** Proves exactly which notice was accepted without retaining raw IP or
  user agent. Admin order detail displays the record.
