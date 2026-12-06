# 0017 — Non-destructive adjustment pipeline in sRGB

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** Platform engineering
- **Related:** ADR 0013, ADR 0014, `spec.md` §6.4, `plan.md` Phase 5 task 5.1, `packages/document/docs/adjustments-spec.md`

## Context

Photos need brightness, contrast, saturation, warmth, tint, highlight, shadow,
sharpness, vignette and black-and-white controls, presets, conservative
auto-enhance and reset. The original upload must never be overwritten, previews
must feel immediate while a slider moves, and the Phase 7 libvips renderer must
produce the same look as the editor. The browser preview is not available to the
render service, so the parameters need a versioned, implementation-independent
definition.

## Decision

- Store adjustments on each photo frame in the Document, not on the asset.
  Originals and processed derivatives stay immutable. The schema defaults are
  neutral and every incoming value is clamped through
  `clampAdjustments()` before a command is committed.
- Define an 8-preset starter set plus reset, conservative auto-enhance and
  apply-to-page/apply-to-book commands. Presets are ordinary parameter bundles,
  so users can fine-tune after applying one and the result remains undoable.
- Publish the adjustment reference in
  `packages/document/docs/adjustments-spec.md` (v1.0.0) and implement pure
  reference functions in `packages/document/src/adjustments.ts`. Phase 7 copies
  these functions into the libvips renderer; the web preview deliberately has an
  independent implementation so golden comparison catches drift.
- Work in sRGB with explicit linear-light conversion for arithmetic. The WebGL
  fragment shader decodes sRGB to linear, applies exposure/contrast/colour/
  highlight/shadow operations, applies sharpening from the four neighbouring
  texels and vignette, then encodes back to sRGB. The Canvas2D fallback follows
  the same parameter order and uses CSS/canvas filters where the browser
  provides them.
- Render previews to a bounded offscreen canvas close to the on-screen size,
  not to full resolution. While a pointer is down use the low-quality path and
  a smaller edge; on release rerender at full preview quality. The 40-photo
  spread benchmark is recorded in `docs/progress.md`.
- Cache rendered previews in a small LRU keyed by source URL, adjustment hash,
  size and quality. The cap is **28 MB** on phones/low-memory devices and
  **72 MB** on desktop. Cache diagnostics are exposed through
  `previewCacheStats()` and `clearPreviewCache()`.
- Golden tests compare the reference implementation against generated fixtures
  with an average ΔE of at most 3, and a preview-path ΔE test checks the browser
  math is still inside the same tolerance.

## Consequences

- Adjustments remain non-destructive, inspectable and cheap to undo; future
  renderers only need the Document and the spec.
- Two implementations require golden tests and a versioned spec. Changing the
  parameter meaning is a spec version change, not a silent UI tweak.
- The preview cache is intentionally small. Large books may re-render a frame
  when it returns to view, but memory stays bounded on phones.
- Canvas2D is a degraded fallback, not a pixel-identical copy of WebGL. It keeps
  the editor usable when WebGL is unavailable; the Phase 7 renderer uses the
  reference implementation.
- Object-storage buckets must allow CORS for preview images. If CORS is not
  configured, the editor quietly shows the unadjusted image instead of failing.
