# 0013 — Canvas engine for the manual editor

- **Status:** Accepted
- **Date:** 2026-12-04
- **Deciders:** Platform engineering
- **Related:** ADR 0014, `spec.md` §6 and §10, `plan.md` Phase 4 task 4.1

## Context

The manual editor must render a 40-photo spread, page trims, bleed/safe/spine and
centre-fold guides, multi-page covers, selection handles, rotation, z-order,
snapping, zoom/pan and tablet gestures. It must also render Ethiopic text with
the existing local fonts, stay inside the storefront JavaScript budget and be
lazy-loaded from the storefront.

We compared Konva (through `react-konva`) with a hand-built SVG/DOM scene. Both
were run against the same 40-photo spread in headless Chrome 147. The fixture
created 40 image nodes and 40 labels at 1200 × 800 CSS px. Measurements are in
`docs/performance/phase-4a-canvas-spike.json` and can be reproduced with
`node scripts/canvas-spike.mjs`.

| Measurement          |                 Konva + react-konva |                SVG/DOM |
| -------------------- | ----------------------------------: | ---------------------: |
| Drag throughput      |               60.8 fps, p95 16.7 ms |  60.2 fps, p95 16.7 ms |
| Zoom throughput      |               60.2 fps, p95 16.8 ms |  60.1 fps, p95 16.8 ms |
| 3,000 hit tests      |                             10.2 ms |                18.6 ms |
| Runtime bundle       |       73,067 B gzip / 258,692 B raw |          0 B framework |
| Ethiopic canvas text | 457.6 px wide, 3,809 painted pixels | SVG text 438.2 × 43 px |

Both renderers reached the browser's requestAnimationFrame ceiling in this
fixture. The meaningful differences are hit testing, transform/selection
behaviour, gesture plumbing and bundle cost. The SVG numbers are not a full
like-for-like editor implementation: an SVG editor would need its own scene
graph, transform handles, z-order model, clipping, text measurement and touch
gesture code.

## Decision

Use Konva with `react-konva` as the rendering engine, loaded only inside the
lazy editor chunk.

- Keep all geometry, commands, history, snapping and validation in
  renderer-agnostic TypeScript. Konva only draws the document and emits
  selection/transform/drag intents.
- Render the cover and interior spreads from millimetre document coordinates,
  using a viewport transform for fit, zoom and pan.
- Use Konva's `Transformer` for selection, resize and rotation, its scene graph
  for z-order and hit testing, and pointer/touch events for drag, pinch and pan.
- Draw text with the same local Fraunces, Manrope and Noto Ethiopic families
  used by the storefront. Canvas text shaping was measured with the Ethiopic
  string `ሰላም ዓለም — Luma photobooks`; the measured paint confirms the font
  fallback stack works.
- Lazy-load the editor so the storefront initial bundle is unaffected. The
  Phase 3 baseline is 163,650 B; the editor chunk is not part of it.
- Keep the SVG option as a fallback only if a future requirement needs
  server-rendered vector previews. It is not the editing surface.

## Consequences

- The editor pays a roughly 73 KB gzip runtime cost in its own lazy chunk. This
  is acceptable for a full-screen workspace on tablet and desktop, and is
  explicitly excluded from the storefront budget.
- We gain a mature transform/selection model, faster hit testing and one
  gesture model instead of maintaining equivalent SVG code.
- Konva must be upgraded with React 19 compatibility in mind (`react-konva`
  19.3.2 currently matches React 19). The renderer stays behind our document
  model, so a future swap does not rewrite commands or persistence.
- Canvas content is not DOM-accessible. Toolbars, page strip, history, panels
  and shortcuts remain normal accessible controls; keyboard selection and
  movement are handled by the editor shell, not by the canvas engine.
