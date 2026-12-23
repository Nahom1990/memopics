# ADR 0032 — Animated book viewer rendering and transition engine

- Status: accepted
- Date: 2026-12-22
- Context: Phase 5D shared book viewer (editor preview, admin/template
  preview, share links and storefront flip-through)

## Context

The viewer must show the same document on the editor, admin, share and
storefront surfaces without maintaining separate renderers or degrading the
existing Konva-based `SpreadScene` output (trim clipping, 300 dpi derivative
selection, Latin and Amharic fonts, binding geometry). It also needs an
interruptible closed-cover/spread/back-cover transition, reduced-motion
fallback, keyboard and touch controls, and a low memory footprint on phones.

We compared three ways to animate the page flip on an identical 1200×600 stage
with 600×600 generated raster page art, running five consecutive 600 ms leaf
flips in headless Chrome 147 (SwiftShader software rendering in this
environment). The reproducible spike is
`scripts/book-viewer-spike.mjs`; raw output is
`docs/performance/phase-5d-book-viewer-spike.json`.

| Renderer  | Frames | Avg FPS | p95 gap |  Max gap | Long tasks | Notes                  |
| --------- | -----: | ------: | ------: | -------: | ---------: | ---------------------- |
| CSS 3D    |    181 |    57.8 | 16.8 ms | 116.6 ms |       none | 4 DOM faces            |
| Canvas 2D |    181 |    60.0 | 16.7 ms |  16.8 ms |       none | 2.88 MB backing stores |
| WebGL     |    181 |    60.0 | 16.7 ms |  16.8 ms |       none | 4 textures, ~5.76 MB   |

These numbers are comparative renderer costs on a software GL stack, not a
production GPU frame-rate promise. They show no material headless advantage
that would justify duplicating the existing page rasterization in Canvas/WebGL.

## Decision

Use **CSS 3D DOM leaf faces** for cover and spread flips, layered over the
existing React/Konva `SpreadScene` pages (`SpreadView` extracted to
`book-viewer/spread-view.tsx`).

- A pure state machine (`state-machine.ts`) owns `FRONT_CLOSED`, `SPREAD(i)` and
  `BACK_CLOSED`; transitions retarget from the logical target state and remain
  interruptible. The closed front cover sits over the right half of the centred
  open book (`-w/2`) and the closed back cover over the left half (`+w/2`).
- Pure geometry (`geometry.ts`), rigid gradient/shadow overlays (`shadows.ts`),
  drag/snap thresholds (`drag.ts`) and access-order LRU cache (`cache.ts`) are
  unit tested without a browser.
- One motion config (`config.ts`) owns durations and thresholds. Normal
  open/close is ~800 ms ease-in-out and spread/back-cover flips are ~600 ms;
  reduced motion and test-instant mode use a short/same-state crossfade.
- Binding details are CSS-only: hardcover hinge grooves appear on cover faces
  (left groove on front, right groove on back), layflat has a centre gutter and
  wire-o has punched rings/spine detail. Page faces are not mirrored and keep
  the same renderer on front/back.
- Canvas/WebGL remains a future option only if continuous arbitrary page curl
  becomes a requirement; it would be a separate ADR and renderer.

## Consequences

- Positive: one page renderer/source of truth for all four hosts; existing
  fonts, DPI cap, trim clipping, photos and error/retry handling are reused;
  the viewer is a code-split dynamic chunk and adds no viewer JS/CSS to initial
  editor or storefront route chunks.
- Costs: CSS 3D leaves are rigid planes (no true paper curl); compositing cost
  is browser-dependent and reduced-motion/instant paths intentionally skip the
  3D leaf; WebGL/arbitrary page-curl capabilities are not used.
- Guardrails: any new visual/motion constant belongs in `config.ts`; pure
  state/geometry/drag/shadow/cache behavior must stay covered by
  `model.test.ts`/`cache.test.ts`; Playwright snapshots and frame traces record
  dev/headless behavior rather than production FPS claims.

## Evidence

- `docs/book-viewer.md` — implementation and test guide.
- `docs/performance/phase-5d-book-viewer-spike.json` — spike numbers.
- `docs/screenshots/book-viewer/frame-trace-desktop.json` — dev/headless
  hardcover 20×20 trace (108 frames, 45.2 average FPS, max gap 233.3 ms, ~47.7 MB
  used JS heap) for the 800 ms open + 600 ms spread scenario.
- `tests/e2e-phase5d/` — functional, visual, touch, keyboard, axe and 60-page
  coverage; `docs/screenshots/book-viewer/` — walkthrough video/stills and 30
  five-state snapshots.
