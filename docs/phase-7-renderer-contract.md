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
