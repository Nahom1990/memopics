# 0042 — Order record retention and customer PII erasure

- **Status:** Accepted (Phase 8C)
- **Decision:** Completed/cancelled orders retain order/pricing/payment records
  for a configurable order-record retention period (default 7 years in
  `site_settings.orderRetentionPolicy`, with a required owner legal-review flag
  in the launch gate checklist). Photo object retention remains the existing
  configurable days after an order closes; active orders never purge photos.
  An admin step-up “Erase customer personal data” action replaces order contact
  name, phone, email and note with placeholders, keeps amounts/statuses and
  writes metadata-only audit data (no previous PII values). Phone/email are
  never logged or sent to error reporting; a log-output scan test checks this.
