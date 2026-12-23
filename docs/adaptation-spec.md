# Product adaptation specification (Phase 5C Stages B–D)

Status: implemented on `phase-5c/sizes-and-adaptation` (Stages B, C and D).
Owner package: `@photobook/document` (`packages/document/src/adaptation.ts`,
`template-variants.ts`, `size-change.ts`).
Layout helpers: `@photobook/layout` (`packages/layout/src/adapt.ts`).
Decision record: [ADR 0031](adr/0031-deterministic-size-adaptation.md).

## Goal and contract

When a book is produced in a different trim size, binding or cover type than
the document was authored at, `adaptDocument(document, target, options?)`
computes a new document and a machine-readable report. The engine is pure and
deterministic: same input → byte-equivalent output, no randomness, clock,
network or live catalog lookup.

```ts
adaptDocument(document, targetProduct, { rules?, layoutId?, aspectTolerance? });
adaptDocumentToConfig(document, config, options?);
```

- `document` is migrated/validated as schema version 4 on entry.
- `targetProduct` is a `Product` resolved from the project/catalog snapshot.
  Only its geometry/cover fields are read (plus `rules` defaults); the engine
  never reads hard-coded size/printer limits.
- `options.rules` lets callers supply runtime catalog rules; default is the
  configured product rules. `options.layoutId` prefers a library layout during
  relayout. `options.aspectTolerance` defaults to `0.02`.
- The result keeps the source `pageCount` and page model. If the target binding
  changes page model, or target page count differs from the document's actual
  pages, the engine returns `status: "rejected"` with the unchanged document
  and a report issue (`binding-page-model-mismatch` or `page-count-mismatch`).
  It never drops/adds pages or silently re-paginates.

## Deterministic tier selection

The engine compares content-box scales:
`scaleX = targetContentWidth / sourceContentWidth`,
`scaleY = targetContentHeight / sourceContentHeight`, where content excludes
the document/target physical `safeMm` margins.

1. **uniform** — when `abs(scaleX/scaleY - 1) <= aspectTolerance` and every
   element passes constraints after a centered uniform map of the content box,
   physical safe margins are mapped piecewise outside the content box and all
   interior geometry uses the uniform scale.
2. **constraint** — maps x/y content axes independently through piecewise
   physical margins, then enforces per-element constraints. Elements may be
   clamped, aspect-preserved, anchored, or translated within the trim/bleed
   bounds. If any challenge is unresolvable by clamping, the engine records a
   failure per element with `canRelayout = constraints.allowRelayout`.
3. **relayout** — when the constraint trial fails and every failing element
   permits relayout, the engine tries the relayout pass. Eligible photo frames
   choose a deterministic library layout matching the photo count/shape
   (`preferred layoutId` first, then library order/id); `adaptLayout` maps
   frames/text slots to millimetres and constraints are re-checked. If a layout
   is found and all constraints pass, the relayout tier is selected and
   `selectedLayoutIds` records ids. Otherwise the engine falls back to the
   constraint result and reports `no-relayout-layout`/constraint issues rather
   than inventing invalid geometry.

Cover adaptation always runs against the target snapshot; cover elements are
reported with the cover spread id.

## Physical margins and typography

- Safe margins are mapped piecewise from the source size's physical
  `safeMm`/`bleedMm`/gutter values to the target values, never as a blind
  proportional scale. Interior content is centred in the target safe/content
  box with the mapped outer margin. Gutter/spine-side clearance uses the target
  binding gutter.
- Element typography scales with `sqrt(scaleX * scaleY)` (or the uniform scale
  in the uniform tier), clamped and applied to font-size/tracking fields while
  preserving relative text styling. Font sizes and line heights are clamped to
  valid schema bounds. Elements stay within trim+bleed bounds; constraint
  clamping reports `constraint-clamped` info issues.

## Per-element resize constraints

Schema version 4 adds optional `resizeConstraints` to every element. Migration
from v3 fills defaults:

| Field                                                       | Default                                                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `preserveAspectRatio`                                       | `false` for photo frames, `true` for other elements                                     |
| `allowScale`                                                | `true`                                                                                  |
| `allowRelayout`                                             | `true`                                                                                  |
| `anchor`                                                    | `"center"` (`"top-left"`/`"top-right"`/`"bottom-left"`/`"bottom-right"` also supported) |
| `minWidthMm` / `minHeightMm` / `maxWidthMm` / `maxHeightMm` | optional finite bounds ≥ 0                                                              |

Constraints are enforced after each transform:

- `preserveAspectRatio` keeps the element's source ratio while scaling within
  min/max bounds; otherwise axes scale independently unless bounds clamp them.
- `allowScale: false` restores the source `w`/`h`, anchored inside the mapped
  box according to `anchor`.
- `allowRelayout: false` forbids relayout for that element.
- Min/max bounds are inclusive. Inconsistent bounds report
  `constraint-conflict`; bounds relative to the bleed/trim report
  `constraint-out-of-bounds`/`constraint-clamped`; an element that cannot
  satisfy constraints records `constraintsSatisfied: false` and contributes to
  `metrics.constraintViolations`.

Documents at v1–v3 migrate through `migrateDocument`, preserving geometry and
adding default constraints. `packages/document/document.schema.json` is
regenerated from the v4 schema.

## Photo crop and face safety

For each placed photo frame with an asset:

1. Compute the source visible frame through `frameImageGeometry` at the source
   frame's mm dimensions.
2. Check faces present in `asset.faceBoxes` that were visible in the source
   frame (`faceCropStatus`). Only faces visible in the source crop are required;
   faces already intentionally cropped out are not resurrected.
3. When the target frame would clip a required face, `adaptPhotoCrop` finds a
   deterministic target crop (`x/y/w/h` normalized source coordinates) whose
   aspect matches the target frame: it sizes the crop to cover all required
   faces with padding when padding fits (else the tight face span when it fits),
   clamps to normalized bounds, and anchors the crop to the visible source
   centre/nearest feasible position. Zoom/pan reset to neutral (`zoom: 1`,
   `panX/panY: 0.5`); straighten and flips are preserved. If the target aspect
   makes a required face geometrically impossible to fit fully, the crop is
   placed as close as possible, `faceSafe` is `false`, and a `face-crop-risk`
   warning is reported with the face count.
4. `faceSafe` is `null` when no face check applies, `true` when all required
   faces remain visible, `false` when a face risk remains. `metrics.faceCount`
   counts checked faces and `metrics.faceSafeCount` counts safe faces;
   `metrics.cropsAdjusted` counts adjusted photos.

Crops use asset pixel dimensions, source frame mm dimensions and target frame
mm dimensions; screen pixels do not participate.

## Spread-wide frames

A photo frame whose source box crosses the spread fold is kept as one element
across the new fold. The engine increments `metrics.spreadWideFrames` and emits
`spread-wide-frame-preserved` info for each such frame; it never splits the
frame into per-page elements. Constraints apply to the whole frame and guides
recompute for the target spread width.

## Cover spine and wrap adaptation

Cover geometry comes from the document's target `Product` snapshot via
`coverGeometry` (`coverTurnInMm`, `boardOverhangMm`, `spineWidthMm`; legacy
snapshots default turn-in to 12 mm, new catalog default is 18 mm). The cover is
remapped piecewise by `coverZoneMap`:

- back, spine and front panels keep their left-to-right order;
- spine width change moves front-cover elements by the delta while keeping back
  elements in place; spine-zone elements are remapped relative to the new spine;
- turn-in/overhang and trim dimensions apply around the trim rectangle;
- elements whose source box intersects a spine zone that moves outside it are
  relocated to the nearest cover area and reported as
  `cover-spine-element-relocated`; cover spine changes emit
  `cover-spine-adapted` info (delta in `metrics.spineDeltaMm`);
- spine text narrower than `minimumSpineTextWidthMm` (6 mm) raises
  `spine-text-too-narrow`.

Cover and interior share constraints, typography, crop/face rules and bounds.

## Layout library helpers

`@photobook/layout` exports:

- `aspectFit({ source: {width,height}, target: {width,height}, mode?,
align? })`: pure fit returning `x/y/width/height/scaleX/scaleY/mode/
overflowX/overflowY` for `contain`, `cover` or `stretch`.
- `adaptLayout(layout, { widthMm, heightMm, marginMm?, mode?,
sourceAspectRatio? })`: maps library frames and text slots to millimetre
  boxes inside the margin/safe area, preserving slot order and using the
  layout's optional `aspectRatio`/`aspectFit` metadata.

`LayoutDefinition` supports optional `aspectRatio` and `aspectFit`. The relayout
tier uses these helpers and `layoutsFor` selection deterministically.

## Report contract

```ts
interface AdaptationReport {
  version: 1;
  status: "adapted" | "rejected";
  tier: "uniform" | "constraint" | "relayout" | null;
  deterministic: true;
  source;
  target: {
    key;
    label;
    binding;
    cover;
    pageCount;
    trimWidthMm;
    trimHeightMm;
    safeMm;
    gutterMm;
    spineWidthMm;
  };
  selectedLayoutIds: string[];
  metrics: {
    aspectDelta;
    scaleX;
    scaleY;
    uniformScale: number | null;
    typographyScale;
    safeMarginMm;
    marginDeltaMm;
    spineDeltaMm;
    spreadWideFrames;
    faceCount;
    faceSafeCount;
    cropsAdjusted;
    constraintViolations;
  };
  quality: {
    score: number;
    label: "excellent" | "good" | "fair" | "poor";
    errors;
    warnings;
    info;
  };
  elements: ElementAdaptationReport[];
  issues: AdaptationIssue[];
}
```

`score = max(0, round(100 - 25*errors - 6*warnings - 8*constraintViolations))`.
Labels: `excellent` ≥ 90, `good` ≥ 75, `fair` ≥ 55, otherwise `poor`.
Rejected reports keep the unchanged document, empty `elements`, `tier: null`,
and their error issue.

`ElementAdaptationReport` fields: `elementId`, `spreadId`, `type`, `action`
(`scaled` | `constrained` | `relaid-out` | `unchanged`), `before`/`after`
boxes, `scaleX`, `scaleY`, `fontSizeScale`, `constraintsSatisfied`,
`cropAdjusted`, `faceSafe: boolean | null`, `issues`.

Issue codes are stable: `binding-page-model-mismatch`, `page-count-mismatch`,
`constraint-conflict`, `constraint-out-of-bounds`, `constraint-clamped`,
`face-crop-risk`, `no-relayout-layout`, `relayout-applied`,
`spread-wide-frame-preserved`, `cover-spine-adapted`,
`cover-spine-element-relocated`, `spine-text-too-narrow`. Each issue carries
`code`, `severity` (`info` | `warning` | `error`), `path`, `message`, and
optional `elementId`/`spreadId`.

## Golden snapshots, property tests and contact sheets

- Golden snapshots live in
  `packages/document/src/__fixtures__/adaptation/goldens.json` and are produced
  by `pnpm --filter @photobook/document fixtures:adaptation`; scenarios cover
  uniform (`27x27`), constraint (`a5`), relayout (`a5` with layout id
  `spread-2-1`) and cover spine (`26 mm`). Vitest compares full adapted
  documents and reports.
- Property tests use fast-check over synthetic geometry and enabled catalog
  target sizes: deterministic repeatability, no page/element loss, safe crop
  containment where geometrically possible, clear `face-crop-risk` otherwise,
  and report score bounds.
- `pnpm adapt:contact-sheet` writes one PNG contact sheet and per-size
  attribution/report JSON under `docs/screenshots/sizes-contact-sheet/`, plus
  `index.json`, `attribution.json` and `index.md`. The sheets are diagrammatic
  (cover wrap, first two interior spreads, guides, issue footer) and use
  synthetic fixtures only; no customer media or licensed fonts are embedded.
  Reports include the adaptation report, selected layouts and asset attribution
  metadata.

## Template variants and customer size-change contract (Stages C/D)

`template-variants.ts` defines template versions with `baseSizeId` and
`variants: Record<sizeKey, TemplateSizeVariant>`. A variant contains its
`status` (`auto | reviewed | custom | unavailable`), editable target-size
`document`, and page metadata keyed by `sourcePageKey` with
`adaptation: auto | locked`, derived/extended flags, review flags and page
fingerprints. Origin ids (`sourcePageKey` on pages, `templateElementId`/`slotId`
on elements) are additive optional fields with deterministic fallback so
migrations and older variants still map without a schema bump.

- `createTemplateSizeVariant` runs `changeDocumentSize` using the base document
  as source and target; `regenerateTemplateSizeVariant` updates auto pages from
  a changed base while preserving locked pages and marking affected pages for
  review; `updateTemplateVariantDocument` marks an edited variant `custom`;
  `setTemplateVariantPageAdaptation` toggles `locked`; `markTemplateVariantReviewed`
  clears review flags and stores fingerprints.
- The admin matrix is synthesized from the base row plus variants with status,
  needs-review/locked/out-of-date counts and issue counts. `Generate variants`,
  re-adapt page/size, compare-base and out-of-date banners use these pure
  helpers. Published template versions stay immutable; draft edits publish with
  the version and package export/import carries variants and statuses.
- Offer rules are pure: `unavailable` never offered; `reviewed`/`custom`
  offered by default; `auto` offered only when the template's admin-only
  `offerAutoAdaptedSizes` is true (seed default off). Starter seeds generate
  variants for every enabled binding-applicable size; base `20x20`, `a4`,
  `27x27`, `a5-landscape` and `8x10` are reviewed (three starter families).
- `changeDocumentSize` in `size-change.ts` is the single customer/designer
  mapping entry point. When the source and target variants and origin ids are
  available it maps spreads/pages/elements by `sourcePageKey`/origin id,
  preserving customer photo ids/crops/adjustments, text content/style
  overrides, decorations, and mapping customer-added elements through the
  geometric result. Otherwise (legacy/custom/unavailable/empty variants) it
  falls back to the pure geometric engine. It rejects binding/cover/page-count/
  page-model changes and preserves page/element inventory and customer ids.
- The server `POST /projects/:id/size-change` recomputes the mapping from the
  saved document and target context, validates any supplied candidate with
  `validateIncomingDocument`, enforces offered variants/enabled printable
  combinations/draft-unlocked state, and saves one new revision with a
  `size_changed` event/activity. `GET /size-change/options` and
  `GET /size-change/context?size=` expose availability and source/target
  variant context. The editor preview reuses the same pure mapping and
  optionally a Web Worker above 20 spreads or 100 elements; applying stores one
  undoable history milestone and persisted undo/redo syncs the product size
  through the validated route.

## Non-goals / deferred

- Split covers (separate front/back cover spreads/files): backlog only; the
  cover is adapted as one continuous wrap.
- Page-count/binding re-pagination and page addition/removal: rejected.
- Print rendering, imposition and PDF output remain Phase 7.
- Phase 6 is not started.
