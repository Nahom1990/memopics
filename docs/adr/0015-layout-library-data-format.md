# 0015 — Layout library and theme data format

- **Status:** Accepted
- **Date:** 2026-12-05
- **Deciders:** Platform engineering
- **Related:** ADR 0013, ADR 0014, ADR 0016, `spec.md` §6.1, §6.3, `plan.md` Phase 4 tasks 4.9–4.10

## Context

The editor needs at least 40 one-page layouts, 40 spread layouts and 12 cover
layouts, filtered by photo count and orientation. The same library must drive
thumbnails, applying a layout to a page or spread, and whole-book themes. It
must not require a designer to edit TypeScript for every new layout, and the
browser should not download a large image asset for every preview.

Patterns, stickers and end-paper decoration also need original, recolourable
assets that work at print resolution without a bitmap library.

## Decision

- Store layouts as generated JSON in `packages/layout/src/layouts.json`, with a
  small typed loader in `packages/layout/src/index.ts`. The generator script
  (`packages/layout/scripts/generate-layouts.mjs`) is the source of truth for
  the initial library and can be rerun when the catalogue expands.
- Each layout has a stable id, name, kind (`one-page`, `spread`, `cover`),
  photo count, orientation, optional cover target and normalised frames. Frame
  geometry is `x`, `y`, `w`, `h` in the range `[0, 1]`; the editor maps it into
  millimetre page or spread rectangles. All generated frames are clamped inside
  the unit square.
- Filtering happens in `layoutsFor({ kind, photoCount, orientation, target })`.
  The UI does not duplicate category rules. Applying a layout keeps existing
  photo assignments in order and fills remaining frames with unused photos.
- Cover layouts target the back cover, front cover or the whole wrap. Interior
  layouts apply to the current page or spread and set `spread.layoutId` for
  deterministic previews and tests.
- Draw preview thumbnails from the same frame data as SVG/HTML geometry, not
  screenshots. This keeps previews crisp, localisable and cheap.
- Define three complete themes (Minimal, Bold, Creative) as typed data:
  palette, background, text styles, title/subtitle/body/caption fonts and
  sticker ids. Applying a theme is a command with confirmation and undo.
- Generate patterns and stickers as original SVG data/functions rather than
  bitmap assets. Sticker parts are recolourable through a tint value. End
  papers are rendered from the same document background model.
- `@photobook/layout` is a pure data package. It does not import React, Konva or
  the editor store, so it can be used by tests, server-side rendering and later
  by the renderer.

## Consequences

- The library is reviewable as JSON and testable without a browser. The
  generator keeps the large set consistent while leaving room for hand-tuned
  layouts later.
- Normalised frame coordinates make layouts portable across product sizes and
  both page and spread application. The editor remains responsible for
  clamping to bleed, safe areas and end papers.
- Theme data is declarative; the command layer can preview, validate and undo a
  whole-book change as one history entry.
- SVG previews and asset generators add no image payload to the editor. The
  trade-off is that a future designer-authored layout format will need a
  migration or an export step rather than editing arbitrary JSON directly.
