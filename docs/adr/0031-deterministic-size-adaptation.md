# ADR 0031 — Deterministic document adaptation and per-element resize constraints

- Status: accepted
- Date: 2026-12-18 (Stage B), extended 2026-12-20 (Stages C/D)
- Context: Phase 5C Stage B adaptation engine, extended by template variants
  (Stage C) and server-validated customer/designer size changes (Stage D)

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

## Stage C/D extension — template variants and customer size changes

Template versions keep the base document in `document`/`baseSizeId` and
per-size generated or edited documents in `variants`. Each variant stores a
`status` (`auto`, `reviewed`, `custom`, `unavailable`), its target-size
`document`, and per-page metadata (`sourcePageKey`, `adaptation: auto|locked`,
tier/report summary). Stable `sourcePageKey`, `templateElementId` and `slotId`
origin ids are additive optional fields; older documents receive deterministic
origin ids on read/adaptation without changing the schema version. Published
versions are immutable and export/import round-trips variants and statuses.

Offer eligibility is a pure predicate:
`templateVariantIsOffered(variant, offerAutoAdaptedSizes)`. `unavailable` is
never offered; `reviewed` and `custom` are offered by default; `auto` is
offered only when the admin-only `templates.offerAutoAdaptedSizes` flag is on
(default off). Base-page edits mark derived variants out-of-date via page
fingerprints; regeneration clears warnings on auto pages while locked pages
remain manual. Admin regeneration, re-adapt, review, lock, compare, matrix
and out-of-date actions all operate on drafts and publish with the version.

A customer/designer size change is a dedicated server operation
(`POST /v1/projects/:id/size-change`) that accepts the target product config,
an optional candidate document and the base revision. The server resolves
offered variants and printability/enabled rules, computes the deterministic
mapping itself, validates the candidate inventory/product fields/page count,
and writes one new document revision plus a `size_changed` event/activity in
one transaction. Mapping uses `sourcePageKey`/origin ids to the target variant
while preserving customer photo ids/crops/adjustments, text/style overrides
and customer-added elements via constraints; duplicate/removed spreads and
legacy/custom/empty-variant cases fall back to deterministic geometric
adaptation. Binding, cover and page count changes are rejected. Conflict
responses retain the current revision/document shape, and drafts locked for
review or archived are guarded.

The editor dialog previews mapping, DPI and cover/spine fit and exposes the
same entry point on desktop/tablet/phone. Applying flushes edits, runs
adaptation in a Web Worker above the large-book thresholds
(`SIZE_CHANGE_WORKER_MIN_SPREADS=20` or
`SIZE_CHANGE_WORKER_MIN_ELEMENTS=100`) with a direct fallback, then stores one
undoable history milestone. Persisted undo/redo that changes the product size
syncs the server through the same validated size-change route so local history
never diverges from the saved project config. Offline, save failure and 409
conflicts keep the dialog open with an explicit state.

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
- Template origin ids and per-element resize constraints are additive/optional
  on schema v4 and do not require a version bump.
- Editor/template APIs expose constraints and variant editing; the Phase 7
  renderer consumes the same geometry/crop/spread/cover contract.
- Split covers remain backlog-only. Stage C/D are complete on
  `phase-5c/sizes-and-adaptation`; Phase 6 remains unstarted.
