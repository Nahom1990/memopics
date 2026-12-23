# Animated book viewer

The shared Phase 5D viewer renders a book as a closed front cover, an ordered
sequence of interior spreads, and a closed back cover. It is used by:

- the editor **Preview** action (`apps/web/src/components/editor/editor-preview.tsx`);
- the admin template editor's **Preview** action (`template-editor.tsx`), using
  the live draft and selected size variant with sample-photo URLs;
- read-only share links (`editor/shared-book.tsx`);
- storefront template flip-through (`storefront/template-published-preview.tsx`).

The old `/components/editor/book-preview.tsx` remains as a compatibility alias
exporting `BookViewer`.

## Page model and states

The viewer sequence is:

1. front cover;
2. `document.spreads` in document order;
3. back cover.

This intentionally has no separate cover-wrap/spine page. A spread may be a
single page or two-page spread according to the document/catalog geometry.

`state-machine.ts` exposes:

- `FRONT_CLOSED`
- `SPREAD(0..n-1)`
- `BACK_CLOSED`

`SPREAD(n)` means the first/last interior spread, not a one-page-at-a-time
index. Forward/back navigation and edge clicks move through the ordered states.
A cover open/close rotates the cover leaf; interior navigation rotates the
centre leaf around the binding. Reverse navigation mirrors the forward motion.
Transitions are driven by a logical target state so a new input during an
animation retargets instead of queueing blindly.

### Geometry and binding details

Pure geometry lives in `geometry.ts`:

- Open books are centred on the stage and sized to the selected trim aspect,
  orientation and binding rules, with a stage gutter.
- The closed front cover sits over the **right** half while the book shifts by
  `-w/2`; the closed back cover sits over the **left** half while the book
  shifts by `+w/2`. This keeps both closed states centred.
- Back-cover transitions use the same physical pivot as the spread: a closing
  back leaf starts on the right half (`hinge: left`, front face = last spread
  right), moves to the left half and exposes the back cover; reopening mirrors
  that path.
- Hardcover, layflat and wire-o have token-based stage/card styling and
  binding-specific details. Hardcover hinge grooves appear only on cover faces
  (left groove on front, right groove on back); wire-o rings and layflat gutter
  are CSS details, not extra document pages.
- Page faces are never horizontally mirrored. The back side of a leaf renders
  the correct page face normally.
- Trim/page clipping and source selection still come from the existing
  `SpreadScene`/`SpreadView` path in `spread-view.tsx` (shared with the editor
  overview), so dpi caps, derivatives, Latin/Amharic fonts and clip geometry
  stay identical to the editor.

## Motion and rendering

`config.ts` is the single source for motion, drag, zoom, cache and visual
timing constants. The active implementation is CSS 3D (`ADR 0032`):

- normal cover open/close ≈ 800 ms, ease-in-out;
- normal spread/back-cover flip ≈ 600 ms, ease-in-out;
- rigid page-flip gradients and shadows come from `shadows.ts` / CSS overlays;
- reduced motion uses a ~150 ms crossfade and the same state/control model;
- instant/test mode uses the same target-state crossfade without a leaf.

Only `motionMode === "3d"` renders transition-specific base pages and leaf
overlays. Reduced/instant jumps and reduced motion render the target base state
directly; no stale leaf remains after interruption.

The viewer is loaded with `next/dynamic(..., { ssr: false })` from each host.
It portals its dialog to `document.body`, locks body scroll, and shows a
skeleton until fitted/layout and fonts are ready.

## Controls and accessibility

- Bottom control bar: previous button, current state/label (for example
  `Front cover`, `Spread 2 of 5`, `Back cover`), next button.
- Keyboard: `ArrowLeft`/`ArrowRight`/`PageUp`/`PageDown`/`Space` navigate;
  `Home`/`End` jump to ends; `Escape` closes; tab focus is trapped in the
  dialog and restored to the opener on close.
- Edge clicks navigate; pointer drag uses `drag.ts`: a drag past 35% of the
  leaf width or sufficient velocity snaps to the next state, otherwise it
  snaps back. Touch swipe uses the same thresholds.
- Cover and back cover drags follow the same pivot rules. A fullscreen toggle
  is in the dialog controls.
- The page-jump popover lists every state with a real button + thumbnail
  summary, supports keyboard focus and scrolls a 60-page book without
  rendering all images at once.
- On narrow portrait phones, a one-time rotate hint appears when appropriate.
- Touch double-tap toggles zoom; pinch and pan use `canvas-pan.ts` geometry and
  keep page state intact. Mouse double-click double-taps zoom. Synthetic
  `dblclick` after a touch double-tap is suppressed so zoom does not fire twice.
- Accessibility: `role="dialog"`, `aria-modal="true"`, labelled by the book
  title, polite live region announcing page changes, real buttons with
  accessible names, focus trap excluding `tabindex="-1"` controls, AA token
  contrast, and a screen-reader page list. Jump-popover focus scope is the
  popover while open. Axe checks run in the Phase 5D Playwright suite.

## Loading, cache and errors

`page-source.ts` resolves page URLs from the same document/SpreadScene data
used by the editor. `cache.ts` keeps a bounded LRU (radius 2, limit 24) with
`evictImage`; visible ±2 pages preload while older entries are evicted.

A slow page shows a spinner. A failed page is refreshed once; if it still
fails it shows **Retry**. Retry evicts the failed URL, increments a retry nonce
and reloads; the editor's `refreshPhoto` can refetch the project so refreshed
URLs propagate. Loading/error UI is page-local, so one bad page does not blank
the book.

## Integrations

- Editor preview opens the shared viewer on the live project document and
  selected size/binding. Editor refresh hook re-fetches project photos.
- Admin template editor has a Preview action over the live draft and selected
  size variant; sample photos are mapped to stable URLs for the preview.
- Shared book renders the read-only project snapshot for share links (with
  share links enabled by env in tests).
- Storefront template preview opens the viewer on the published template
  version and keeps its existing start/auto-fill path.
- Tests/admin seeding should avoid mutating the seeded `wanderlight-travel`
  draft; the Phase 5D admin preview test clones an isolated draft and deletes
  it in `finally`.

## Test hook

In development/test builds, `window.__LUMA_BOOK_VIEWER__` exposes:

- `instant` — boolean to force target-state crossfade without leaf motion;
- `durations` — optional motion overrides;
- `getMetrics` — current transition/trace metrics.

`instant`/`durations` are read on viewer render. `data-*` attributes on the
dialog expose state, transition mode, size and binding for Playwright without
depending on CSS class names.

## Performance evidence

Measured in this repository's headless/dev environment; treat as relative
evidence, not production FPS guarantees:

- Renderer spike (`scripts/book-viewer-spike.mjs` →
  `docs/performance/phase-5d-book-viewer-spike.json`): CSS 3D 57.8 avg FPS,
  p95 16.8 ms, max 116.6 ms; Canvas 2D and WebGL 60 avg FPS, max 16.8 ms on
  SwiftShader. See ADR 0032 for the decision.
- Viewer frame trace (`docs/screenshots/book-viewer/frame-trace-desktop.json`):
  hardcover 20×20, 800 ms cover open + 600 ms spread flip, 108 frames,
  45.2 avg FPS, avg gap 22.1 ms, p95 33.4 ms, max gap 233.3 ms, long tasks
  160/92/67/169/54 ms, ~47.7 MB used JS heap. The test gate uses relaxed
  dev/headless bounds (`averageFps > 15`, `maxGap < 800`, no long task > 600 ms)
  and records the actual numbers.
- Production build chunking: viewer dynamic implementation
  `0quvn82lcpmyq.js` ≈ 39.7 KB raw / 11.8 KB gzip; viewer CSS
  `3_fjstksrt52k.css` ≈ 21.2 KB raw / 4.2 KB gzip. Route-client manifest initial
  JS for share/template/editor is ≈ 13.1 / 19.4 / 24.0 KB gzip respectively
  and does **not** include the viewer chunk or CSS. The viewer loads only when
  opened.

## Verification

```bash
pnpm test                 # unit suites, includes book-viewer/model + cache tests
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build
pnpm exec playwright test -c playwright.phase5d.config.ts  # 20 tests
node scripts/book-viewer-spike.mjs                         # renderer spike
```

Phase 5D Playwright runs with one worker and `apps/web/.next` removed first
when starting a new dev server (stale Next dev output can otherwise cause
navigation reload loops). Coverage includes desktop/tablet/390px touch,
navigation and interruption, reduced motion, fullscreen, jump popover, non-blank
page checks, error refresh/retry, all bindings/orientations, 60-page book,
template/share entry points, frame traces, axe and keyboard-only flows. Visual
snapshots: 30 PNGs in
`docs/screenshots/book-viewer/snapshots/desktop/` — hardcover/layflat/wire-o ×
20×20 and 8×10 × front/first/middle/last/back. Walkthrough video/stills are in
`docs/screenshots/book-viewer/`.

## Known limits

- Leaves are rigid CSS 3D planes; there is no continuous curl or page thickness
  simulation.
- CSS 3D/headless performance numbers are environment-specific; production
  hardware should be re-measured before making FPS claims.
- Zoom/pan is view-only and resets on state navigation; it is not persisted.
- The old `tests/e2e-phase5c/sizes.spec.ts` admin/customer specs are sensitive
  to the seeded starter draft state; reset the seed (or run the full suite from
  a fresh reset) if a prior manual/regression run has changed review flags.
