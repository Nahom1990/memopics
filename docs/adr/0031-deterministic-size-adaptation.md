# ADR 0031 — Deterministic document adaptation and per-element resize constraints

- Status: accepted
- Date: 2026-12-18
- Context: Phase 5C Stage B

## Decision

A book adapted to another trim size uses a pure, deterministic engine in
`@photobook/document` (`adaptation.ts`) with three ordered tiers: uniform,
constraint and relayout. It reads target geometry only from the project/product
snapshot and never from live admin catalog rows or hard-coded size tables.

- **Physical, not pixel, transformations.** Safe/bleed/gutter margins map
  piecewise from source to target physical values; typography scales by the
  clamped geometric mean of x/y scale.
- **Schema v4 constraints.** Every element may carry `resizeConstraints`
  (`preserveAspectRatio`, `allowScale`, `allowRelayout`, optional min/max mm,
  `anchor`). Migration v3→v4 fills defaults (photo frames aspect-unlocked, other
  elements aspect-locked, scale/relayout allowed, centre anchor).
- **Face-safe crops.** Only faces visible in the source frame are required in
  the target frame. Crops are recomputed from image pixels and target frame mm
  geometry to include required faces with padding when possible; neutral
  zoom/pan, preserved straighten/flip; impossible faces remain explicitly
  reported as `face-crop-risk` rather than asserted safe.
- **Spread-wide frames stay whole.** A frame crossing the fold stays one element
  and the report records the preserved spread-wide frame.
- **Cover wrap derives from the target snapshot.** Back/spine/front zones are
  remapped piecewise for the target spine/turn-in/overhang. Collapsed spine
  zones relocate survivors and report it; split covers are out of scope.
- **Layout library can re-layout.** `@photobook/layout` provides pure
  `aspectFit` and `adaptLayout` helpers plus optional `aspectRatio`/`aspectFit`
  layout metadata; the relayout tier uses them when constraint failures all
  allow relayout and records selected layout ids.
- **Rejection instead of silent damage.** Binding page-model or page-count
  changes are rejected with the document unchanged and structured report issues.
  Constraint violations are reported; impossible layouts reject rather than
  producing out-of-trim geometry.
- **Report and evidence.** Adaptation returns a versioned report with metrics,
  quality score/label and stable issue codes. Golden fixtures, fast-check
  property tests, and generated per-size contact sheets + attribution reports
  provide regression and visual evidence.

## Alternatives considered

- **Uniform scaling only.** Rejected: harms typography, margins and face safety
  on changed aspect ratios and cannot honour per-element limits.
- **Mutate the live catalog/size definitions or auto-repaginate.** Rejected:
  existing books are snapshotted; adding/removing pages needs editorial intent
  and binding re-pagination planning.
- **Split spread-wide images at the fold.** Rejected: destroys one-element
  semantics and crop control; split covers/split frames are backlog items.
- **Store pixel-based adaptations.** Rejected: print output must be resolution
  independent and reproducible from document snapshot + assets.

## Consequences

- Document schema version is 4; existing v1–v3 documents migrate on read.
- Editor/template APIs can expose constraints later without schema changes.
- Stage B provides the geometry/crop/spread/cover contract the Phase 7 renderer
  will consume; renderer/contact sheets do not substitute for print output.
- Split covers remain backlog-only and Stage C/D remain deferred pending an
  explicit `continue`.
