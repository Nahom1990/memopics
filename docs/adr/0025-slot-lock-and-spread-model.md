# ADR 0025 — Template slots, customer editability and repeatable spreads

- Status: accepted
- Date: 2026-12-12
- Context: Phase 5B.4

## Decision

Template behaviour is expressed on the shared document model:

- Photo frames may be template photo slots with orientation, role, priority,
  may-be-empty and separate sample-photo/sample-asset references.
- Text elements may be template text slots with prompt, maximum characters,
  dynamic field and auto-fit.
- Elements have explicit `customerEditable`; template mode also uses the editor
  `locked` flag for stronger authoring locks.
- Spreads carry a page type, repeatability and min/max repeats, and an optional
  flag. Auto-fill may duplicate repeatable spreads and remove optional spreads
  within those limits.

Locks are enforced by the editor/store commands and by template validation, not
only by hiding controls.

## Why

- One document schema keeps authoring, customer editing, preflight and rendering
  aligned.
- Orientation and role metadata let the deterministic filler produce sensible
  books without AI.
- Repeatable/optional spreads let a 12-page baby book and a 40-photo travel book
  share one authored template.
- Explicit customer editability prevents customers from breaking fixed brand or
  decorative elements.
- Admin-only authoring needs richer controls than the customer editor, but the
  data must remain portable.

## Consequences

- The template editor exposes slot and spread dialogs, a theme editor, saved
  browser layouts and a test-photo preview.
- Validation covers slot ranges, repeat ranges, required empty slots, cover
  wrap, safe area, fonts, licences and binding/page rules.
- Preflight is shared; critical issues block publish and warnings require
  acknowledgement.
- Customer saves still validate the document but cannot alter template-only
  contract fields through the normal command surface.
