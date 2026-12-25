# 0040 — Production copy is an isolated working document

- **Status:** Accepted (Phase 8C; production canvas update 2026-12-25)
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
- **Canvas runtime update (2026-12-25):** The active production copy opens in the
  shared visual `EditorWorkspace` canvas, panels, inspector, preview, undo/redo,
  history and mobile tools instead of a JSON editor. Production runtime mode
  uses a synthetic `ProjectDetail` id `production:${orderId}` and disables
  customer-project API mutations, project analytics events, photo uploads/deletions,
  smart photo actions, checkout/preflight/size/template actions, customer share
  links and customer autosave. The canvas autosaves through
  `PUT /v1/admin/orders/:id/production-copy` with expected revision and note;
  the API validates the full document schema and rejects changes to ordered
  `size`, `binding` or `coverType`. Snapshot photos carry read-only signed URLs
  plus width/height/DPI/capture/blur/warning metadata for canvas layout. The
  custom production top bar exposes save status/revision, undo/redo, history,
  preview and customer-version compare; the revisions dialog lists saved
  revisions and resets to the customer snapshot with a required reason.
- **Consequences:** Production edits cannot change what the customer approved,
  designer edits are attributable, and a reset keeps an audit/archival trail.
  Format mismatches fail server-side even if a crafted client sends them, and
  the production editor never writes the customer project or snapshot.
