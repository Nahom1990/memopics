# 0040 — Production copy is an isolated working document

- **Status:** Accepted (Phase 8C)
- **Decision:** `order_snapshots` remain the immutable customer-final version.
  Staff create an `order_production_copies` row (at most one active per order,
  enforced by a partial unique index) holding a separate document, revision,
  archive state and append-only `order_production_copy_revisions`. Saves require
  the expected copy revision and are audited. Reset archives the active copy
  read-only and creates a fresh copy from the customer snapshot. The UI shows
  “Customer's final version, order CODE” and “Production copy for order CODE”
  banners and a before/after view; customer projects and snapshots are never
  written. Originals are shared read-only through short-lived admin-only signed
  URLs; missing objects from retention produce a clear unavailable message, not
  a broken image. `order_render_outputs` is the empty placeholder for Phase 7;
  no print PDF generation exists.
- **Consequences:** Production edits cannot change what the customer approved,
  designer edits are attributable, and a reset keeps an audit/archival trail.
