# 0019 — Preview uses the same Document and preview derivatives

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** Platform engineering
- **Related:** ADR 0017, `spec.md` §6.7, `plan.md` Phase 5 task 5.4

## Context

Preview must show the finished book spread by spread, start from a closed book,
honour the binding, work with keyboard, swipe and buttons, and never expose
originals. A second rendering implementation would drift from the editor.

## Decision

- Reuse `BookPreview` for the editor preview and the public share page. It walks
  the same Document model and renders text, shapes, stickers, QR codes, end
  papers and adjusted photo frames.
- Open on a closed-book cover. The first interaction opens the cover. Lay-flat
  books show a continuous spread with no gutter; standard bindings show the
  gutter. The footer reports the current page range and expiry where relevant.
- Navigate with previous/next buttons, ArrowLeft/ArrowRight and PageUp/PageDown,
  horizontal swipe, and a visible future page-turn animation. The animation is
  skipped in favour of a slide/fade when `prefers-reduced-motion` is set.
- Use preview derivatives and the preview adjustment path. The API never sends
  original keys, EXIF, GPS or face boxes to a preview consumer.
- The editor header keeps a single full-screen preview surface; the public share
  page mounts the same component in read-only mode.

## Consequences

- Preview stays honest: what the user sees is built from the saved document and
  the same asset derivatives used by the editor.
- The public page depends on preview derivatives being available. Missing
  derivatives degrade to an empty photo frame rather than exposing an original.
- Swipe and page-turn are deliberately simple; a full physics page curl is
  deferred because it adds cost without improving print confidence.
