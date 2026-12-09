const page = (id: string) => ({ id, label: id, endPaper: false, locked: false });

const photoFrame = (id: string, photoId: string, x = 20, y = 20) => ({
  id,
  type: "photo-frame",
  x,
  y,
  w: 120,
  h: 120,
  rotation: 0,
  z: 0,
  locked: false,
  opacity: 1,
  photoId,
  crop: { x: 0, y: 0, w: 1, h: 1, zoom: 1, panX: 0.5, panY: 0.5 },
  adjustments: {
    brightness: 0,
    contrast: 0,
    saturation: 0,
    warmth: 0,
    tint: 0,
    highlights: 0,
    shadows: 0,
    sharpness: 0,
    vignette: 0,
    blackAndWhite: false,
  },
  border: { widthMm: 0, color: "#ffffff" },
  shadow: false,
});

/** A version 0 document used to prove the migration path. */
export const documentV0Fixture = {
  schemaVersion: 0,
  id: "document-fixture",
  projectId: "project-fixture",
  product: {
    size: "20x20",
    binding: "hardcover",
    coverType: "softcover",
    pageCount: 4,
    paper: "Matte 170 gsm",
    trimWidthMm: 200,
    trimHeightMm: 200,
    bleedMm: 3,
    safeMm: 5,
    gutterMm: 10,
  },
  cover: {
    id: "cover-fixture",
    kind: "cover",
    pages: [page("cover-back"), page("cover-spine"), page("cover-front")],
    background: { type: "color", color: "#fffaf4" },
    elements: [photoFrame("cover-photo", "photo-one", 30, 30)],
    locked: false,
  },
  spreads: [
    {
      id: "spread-one",
      kind: "interior",
      pages: [page("page-one"), page("page-two")],
      background: { type: "color", color: "#fffaf4" },
      elements: [photoFrame("photo-element-one", "photo-one")],
      locked: false,
    },
    {
      id: "spread-two",
      kind: "interior",
      pages: [page("page-three"), page("page-four")],
      background: { type: "color", color: "#fffaf4" },
      elements: [photoFrame("photo-element-two", "photo-two", 220, 20)],
      locked: false,
    },
  ],
  photos: [
    {
      id: "photo-one",
      originalKey: "originals/project-fixture/photo-one",
      editKey: "derivatives/project-fixture/photo-one/edit.webp",
      widthPx: 1600,
      heightPx: 1200,
      dpi: 300,
    },
    {
      id: "photo-two",
      originalKey: "originals/project-fixture/photo-two",
      editKey: "derivatives/project-fixture/photo-two/edit.webp",
      widthPx: 1200,
      heightPx: 1600,
    },
  ],
} as unknown as Record<string, unknown>;

/**
 * Version 1 document: adjustments/crop exist but the Phase 5 fields
 * (presetId, straighten, flip, accent tokens, milestones) do not.
 */
export const documentV1Fixture = {
  schemaVersion: 1,
  id: "document-v1-fixture",
  projectId: "project-fixture",
  revision: 0,
  product: {
    size: "20x20",
    binding: "hardcover",
    coverType: "softcover",
    pageCount: 4,
    paper: "Matte 170 gsm",
    trimWidthMm: 200,
    trimHeightMm: 200,
    bleedMm: 3,
    safeMm: 5,
    gutterMm: 10,
  },
  theme: {
    id: "minimal",
    accentColors: ["#b85c38", "#2f4b3f", "#e7d8c9"],
    fontPairing: { display: "Fraunces", body: "Manrope" },
  },
  cover: {
    id: "cover-v1",
    kind: "cover",
    pages: [page("cover-back-v1"), page("cover-spine-v1"), page("cover-front-v1")],
    background: { type: "color", color: "#fffaf4" },
    elements: [
      { ...photoFrame("cover-photo-v1", "photo-v1", 30, 30), adjustments: { brightness: 0.1 } },
    ],
    locked: false,
  },
  spreads: [
    {
      id: "spread-v1",
      kind: "interior",
      pages: [page("page-v1-a"), page("page-v1-b")],
      background: { type: "color", color: "#fffaf4" },
      elements: [photoFrame("photo-element-v1", "photo-v1")],
      locked: false,
    },
  ],
  assets: {
    "photo-v1": {
      photoId: "photo-v1",
      originalKey: "originals/project-fixture/photo-v1",
      editKey: "derivatives/project-fixture/photo-v1/edit.webp",
      widthPx: 1600,
      heightPx: 1200,
    },
  },
} as unknown as Record<string, unknown>;
