# Phase 7 renderer contract: one photo across a spread

Phase 5 layouts can place a single photo frame across the centre fold. That frame
is one Document element, not two page-local copies. Phase 7 must render and
split it without changing its crop, pan, zoom, straighten or flip.

## Document contract

- A spread-wide photo is one `PhotoFrameElement` whose rectangle intersects both
  page rectangles of one spread:
  `frame.x < foldX` and `frame.x + frame.w > foldX`.
- The frame is owned by the spread (`spread.elements`), never duplicated into two
  page elements and never stored as two assets.
- Crop state stays on the one frame: `crop.x/y/w/h`, `crop.zoom`,
  `crop.panX/panY`, `crop.straighten`, `crop.flipX/flipY`.
- Text slots from a layout are ordinary `TextElement`s on the same spread and are
  stacked after the photo in the same `replace-photo-frames` command.
- Undo/redo and autosave treat the frame and its text slots as one document
  change. A renderer must not create new document elements.

## Geometry contract

- Renderers must call `frameImageGeometry({ imageWidthPx, imageHeightPx,
frameWidth, frameHeight, crop })` from `@photobook/document` or port its maths
  exactly. The helper is shared by the editor, preview and tests.
- `frameWidth` and `frameHeight` are the full frame size in millimetres, even when
  the frame crosses the fold. Do not evaluate the crop against half a spread.
- `panX`/`panY` select a point inside the helper's travel range. The helper
  guarantees every frame corner remains inside the source crop; renderers must
  not re-clamp pan against page-local dimensions.
- Straighten rotates the source inside the frame. Flip mirrors it after the crop
  transform. Neither operation changes the frame rectangle or the fold.
- Render at a single spread scale, then split. Do not scale each page separately;
  that changes interpolation, text metrics and image offsets across the seam.

## Print and pre-flight contract

- DPI is measured from the source pixels used by the full frame, not one page:
  `printedWidthMm = frame.w`. The editor tooltip uses the same width:
  `Best for photos wider than N px`.
- Pre-flight may flag important text or faces crossing the fold only when face
  boxes exist for the asset. The flags are advisory, not destructive.
- Lay-flat: print the spread as one continuous image and split at the fold. No
  gutter loss.
- Hardcover and perfect-bound: keep a clear gutter warning and a visible safe-area
  guide in editing surfaces. Print splitting may lose roughly 5 mm either side of
  the fold; renderer output must use the print supplier's gutter value, not the
  editor guide.
- Wire-O: one-photo spread layouts are not offered, so the renderer should not
  receive a spread-wide single-photo frame from that product configuration. If a
  legacy document contains one, treat it as an ordinary frame and warn.

## Output contract

- Produce left-page and right-page images from the same source render, at the
  same DPI and colour profile, with the fold as the split line.
- Each page includes its own bleed and crop marks. The split must not introduce a
  white seam, duplicated pixels or a second crop.
- Keep the original single-frame Document as the source of truth for reprints and
  share links. The split is a render-time artifact.

## Text layout and wrapping contract

Preview and Phase 7 must consume the same Document text fields and reproduce the
editor's Konva layout. Do not apply a second wrapping algorithm.

- A `TextElement` is a fixed box (`x`, `y`, `w`, `h`). `style.fontSizePt` is the
  only source of glyph size. Edge handles change `w` or `h` only; they never
  change font size, line height, letter spacing or glyph proportions. Corner
  handles scale the box and `style.fontSizePt` together in one document command.
- Text is laid out in millimetres from `pointsToMm(style.fontSizePt)`. Line
  height is `style.lineHeight × font size`. Letter spacing is
  `pointsToMm(style.letterSpacingPt)` per grapheme. Text is clipped to the box;
  the editor shows an overflow marker and the tooltip
  `Text is cut off, enlarge the box`. Phase 7 must clip, not shrink glyphs.
- `style.autoFit` (labelled **Auto-grow height** in the editor) means the box
  height follows the measured text. The editor writes the measured height back
  to the Document; Phase 7 must use the stored `h`.
- Word wrapping matches Konva 10 `wrap="word"`: a break opportunity exists at a
  space, after a dash that is not part of a longer dash run, and next to CJK
  characters (excluding CJK no-line-start/no-line-end punctuation). Lines are
  measured with the canvas font metrics after `canvasTextContent()` has inserted
  a break opportunity after Ethiopic word separators U+1361–U+1368. A trailing
  space at the break is trimmed; the next line starts on the first non-space
  grapheme.
- Ethiopic text uses grapheme clusters, not UTF-16 code units. Font fallback is
  `style.fontFallbackFamily`; the editor records Noto Sans Ethiopic when a
  Latin-only family is selected. Phase 7 must load the same family and fallback.
- Alignment is `left`, `center`, `right` or `justify`. Justification distributes
  space between words inside the fixed width; the last line of a paragraph is
  left-aligned (Konva's `justify` behaviour). Vertical alignment is `top`,
  `middle` or `bottom` inside the fixed height.
- Rotation is around the box's top-left corner. The wrapper and Phase 7 must
  rotate the complete laid-out box, not reflow text after rotation.
- Exporters must never read Konva node `scaleX`/`scaleY`; the Document rectangle
  and font size are authoritative. The editor resets node scale to 1 after every
  transform.

## Cover wrap, spine zones and clipping (Phase 5B Round 4)

- A cover is one `Spread` with `kind: "cover"` and three page records in order
  `back`, `spine`, `front`. `cover.spineWidthMm` is documentation only; the
  authoritative width is `coverWrapMm({ size, binding, pageCount }).spineMm`.
  Binding constants live in `ProductRules.bindings[].spineWidthMm`: 10 mm for
  hardcover, perfect-bound and lay-flat, and 0 mm for Wire-O. The same function
  computes the wrap and is used by documents, pre-flight and renderers.
- `cover.coverBackgrounds` stores an optional `target` plus optional `back`,
  `spine` and `front` backgrounds. `target: "whole"` is the shared wrap
  background in `cover.background`; a zone value overlays that zone. Renderers
  paint whole, then back, spine and front, then cover elements.
- Elements are owned by the cover spread and may cross the spine/fold. The
  spine is an internal boundary and must never clip. Only the outer wrap edge
  clips.
- Text has an arbitrary `rotation`. Reading direction is represented by
  `rotation: 90` (top-to-bottom) or `-90` (bottom-to-top), with `x/y/w/h`
  adjusted so the rotated box centre is preserved. Renderers must not
  re-orient text to fit the spine.
- Clipping rectangles are produced by `spreadClipRect(document, spread, mode)`.
  `"print"` includes the outer bleed/turn-in; `"preview"` uses trim. Interior
  spreads clip at the spread rectangle (the fold is internal); covers clip at
  the back-left to front-right trim/wrap outer edge.
- `elementPlacement(element, clip)` returns the rotated bounding box, visible
  rectangle, visible fraction and `inside | partly-outside |
completely-outside`. Pre-flight reports partly outside as info and completely
  outside as a warning. Fully off-page elements remain selectable through
  pre-flight “Show me” and the selection inspector.
- DPI remains calculated from the whole frame. When less than half of a photo is
  visible, pre-flight adds the visible percentage to the DPI message rather than
  reducing the computed DPI.
- Storefront flip-through presents the front cover first, interior spreads, and
  the back cover last; it does not create a synthetic spine page. The editor,
  preview, overview and share view render the full back-spine-front wrap.

## Template migration

- Document schema version 3 adds `cover.coverBackgrounds` and the configured
  spine constant. Migrating a v2 cover inserts a spine page when it has only
  back/front pages, shifts front-cover elements by the spine-width delta, adds
  `{ target: "whole" }`, and leaves back-cover and interior coordinates and
  appearance unchanged.
- Published template versions are immutable and are migrated on read. Saves
  never rewrite an old published payload.

## Print catalog, equipment and product snapshots

- Sizes, bindings, cover types, page limits, cover turn-in, board overhang,
  spine width and price factor are snapshotted onto each project/document. The
  Phase 7 renderer must consume the document/product snapshot; it must not read
  today's live catalog and reflow or resize an existing book.
- The pure printability engine in `@photobook/document` (seeded from the
  database `print_sizes`, `print_equipment` and `print_combinations` tables)
  evaluates interior and cover units separately, including rotation,
  borderless capability, minimum sizes, finishing processes and recommended
  in-service equipment. Renderer/export jobs should use the same snapshot and
  equipment selection that created the order, and record the chosen process
  and printer in production metadata.
- Equipment limits left empty in the registry mean “not checked”, not
  unlimited and not unsupported; renderer contracts must propagate that
  distinction rather than inventing limits.
- When a size or binding changes, the deterministic adaptation spec in
  `docs/adaptation-spec.md` is the only supported geometry transform; exported
  layouts keep spread-wide frames as one element across the fold, adapt crops
  with face-safe handling and derive cover spines from the target binding.
