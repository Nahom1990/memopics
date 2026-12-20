import { z } from "zod";

export const CURRENT_DOCUMENT_VERSION = 4;

export const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i, "Use a six-digit hex colour such as #1f2937.");

export const photoAdjustmentsSchema = z.object({
  brightness: z.number().min(-1).max(1).default(0),
  contrast: z.number().min(-1).max(1).default(0),
  saturation: z.number().min(-1).max(1).default(0),
  warmth: z.number().min(-1).max(1).default(0),
  tint: z.number().min(-1).max(1).default(0),
  highlights: z.number().min(-1).max(1).default(0),
  shadows: z.number().min(-1).max(1).default(0),
  sharpness: z.number().min(0).max(1).default(0),
  vignette: z.number().min(0).max(1).default(0),
  blackAndWhite: z.boolean().default(false),
  /** Last preset applied. Parameters remain authoritative. */
  presetId: z.string().min(1).max(60).nullable().default(null),
});

export const cropSchema = z.object({
  x: z.number().min(0).max(1).default(0),
  y: z.number().min(0).max(1).default(0),
  w: z.number().positive().max(1).default(1),
  h: z.number().positive().max(1).default(1),
  zoom: z.number().positive().max(10).default(1),
  /** Pan of the cropped image inside its frame, 0 = top/left, 1 = bottom/right. */
  panX: z.number().min(0).max(1).default(0.5),
  panY: z.number().min(0).max(1).default(0.5),
  /** Straighten angle in degrees, -15..15. */
  straighten: z.number().min(-15).max(15).default(0),
  flipX: z.boolean().default(false),
  flipY: z.boolean().default(false),
});

export const faceBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().positive().max(1),
  h: z.number().positive().max(1),
});

export const templatePhotoSlotSchema = z.object({
  orientation: z.enum(["any", "portrait", "landscape", "square"]).default("any"),
  role: z.enum(["hero", "standard", "detail"]).default("standard"),
  priority: z.number().int().min(0).max(99).default(0),
  mayBeEmpty: z.boolean().default(true),
  samplePhotoId: z.string().min(1).max(120).nullable().default(null),
  sampleAssetId: z.string().min(1).max(120).nullable().default(null),
});

export const templateTextSlotSchema = z.object({
  prompt: z.string().min(1).max(120).default("Add your text"),
  maxChars: z.number().int().min(1).max(2000).default(120),
  field: z
    .enum(["custom", "title", "subtitle", "caption", "date", "date_range", "place"])
    .default("custom"),
  autoFit: z.boolean().default(false),
});

export const resizeConstraintsSchema = z.object({
  minWidthMm: z.number().positive().max(4000).optional(),
  minHeightMm: z.number().positive().max(4000).optional(),
  maxWidthMm: z.number().positive().max(4000).optional(),
  maxHeightMm: z.number().positive().max(4000).optional(),
  /** Fit the original aspect ratio inside the mapped box on resize. */
  preserveAspectRatio: z.boolean().default(false),
  /** Constraint adaptation may scale this element. */
  allowScale: z.boolean().default(true),
  /** Relayout may place this element into a library frame. */
  allowRelayout: z.boolean().default(true),
  anchor: z.enum(["start", "center", "end"]).default("center"),
});

export const elementBaseFields = {
  id: z.string().min(1).max(120),
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().positive(),
  h: z.number().finite().positive(),
  rotation: z.number().finite().default(0),
  z: z.number().int().min(0).default(0),
  locked: z.boolean().default(false),
  opacity: z.number().min(0).max(1).default(1),
  /**
   * Theme accent token. When set, the renderer resolves the element colour from
   * document.theme.accentColors[slot] so accent changes cascade in one command.
   */
  accentSlot: z.number().int().min(0).max(2).nullable().default(null),
  /**
   * Template authoring marker. `photo` slots receive customer photos on project
   * creation; `text` slots receive deterministic title/date placeholders.
   * Ordinary customer documents leave both fields null.
   */
  templateSlot: z.enum(["photo", "text"]).nullable().default(null),
  templateSlotLabel: z.string().max(80).nullable().default(null),
  /** Template mode only: a customer may not select, move or delete this element. */
  customerEditable: z.boolean().default(true),
  templatePhotoSlot: templatePhotoSlotSchema.nullable().default(null),
  templateTextSlot: templateTextSlotSchema.nullable().default(null),
  /** Optional per-element limits applied by the size adaptation engine. */
  resizeConstraints: resizeConstraintsSchema.optional(),
  /** Stable origin id kept when a template element is mapped across size variants. */
  templateElementId: z.string().min(1).max(120).optional(),
  /** Stable slot/origin id used to map customer edits back to template variants. */
  slotId: z.string().min(1).max(120).optional(),
};

const elementBaseSchema = z.object(elementBaseFields);

export const photoFrameSchema = elementBaseSchema.extend({
  type: z.literal("photo-frame"),
  photoId: z.string().min(1).nullable().default(null),
  crop: cropSchema.default(cropSchema.parse({})),
  adjustments: photoAdjustmentsSchema.default(photoAdjustmentsSchema.parse({})),
  border: z
    .object({
      widthMm: z.number().min(0).max(20).default(0),
      color: hexColorSchema.default("#ffffff"),
    })
    .default({ widthMm: 0, color: "#ffffff" }),
  shadow: z.boolean().default(false),
});

export const textStyleSchema = z.object({
  fontFamily: z.string().min(1).max(120).default("Manrope"),
  /** Explicit fallback recorded for scripts the selected family does not cover. */
  fontFallbackFamily: z.string().min(1).max(120).nullable().default(null),
  fontSizePt: z.number().finite().min(4).max(240).default(12),
  weight: z.number().int().min(100).max(900).default(400),
  italic: z.boolean().default(false),
  color: hexColorSchema.default("#1f2937"),
  align: z.enum(["left", "center", "right", "justify"]).default("left"),
  lineHeight: z.number().min(0.6).max(3).default(1.25),
  letterSpacingPt: z.number().min(-10).max(40).default(0),
  verticalAlign: z.enum(["top", "middle", "bottom"]).default("top"),
  textStyle: z.enum(["title", "subtitle", "body", "caption"]).default("body"),
  shadow: z.boolean().default(false),
  autoFit: z.boolean().default(false),
});

export const textElementSchema = elementBaseSchema.extend({
  type: z.literal("text"),
  content: z.string().max(2000).default("Your words"),
  style: textStyleSchema.default(textStyleSchema.parse({})),
});

export const shapeElementSchema = elementBaseSchema.extend({
  type: z.literal("shape"),
  shape: z.enum(["rectangle", "ellipse", "line"]).default("rectangle"),
  fill: hexColorSchema.default("#e7d8c9"),
  stroke: hexColorSchema.default("#4b4038"),
  strokeWidthMm: z.number().min(0).max(20).default(0),
  radiusMm: z.number().min(0).max(80).default(0),
});

export const stickerElementSchema = elementBaseSchema.extend({
  type: z.literal("sticker"),
  assetId: z.string().min(1).max(120),
  tint: hexColorSchema.nullable().default(null),
});

export const qrCodeElementSchema = elementBaseSchema.extend({
  type: z.literal("qr-code"),
  url: z.string().url().max(2048).default("https://luma.com.et"),
  foreground: hexColorSchema.default("#1f2937"),
  background: hexColorSchema.default("#ffffff"),
});

export const documentElementSchema = z.discriminatedUnion("type", [
  photoFrameSchema,
  textElementSchema,
  shapeElementSchema,
  stickerElementSchema,
  qrCodeElementSchema,
]);

export const backgroundSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("color"),
    color: hexColorSchema.default("#fffaf4"),
    opacity: z.number().min(0).max(1).default(1),
    accentSlot: z.number().int().min(0).max(2).nullable().optional(),
  }),
  z.object({
    type: z.literal("pattern"),
    patternId: z.string().min(1).max(120),
    color: hexColorSchema.default("#e7d8c9"),
    opacity: z.number().min(0).max(1).default(0.45),
    scale: z.number().positive().max(10).default(1),
    accentSlot: z.number().int().min(0).max(2).nullable().optional(),
  }),
  z.object({ type: z.literal("none") }),
]);

export const coverBackgroundTargetSchema = z.enum(["whole", "back", "spine", "front"]);
export const coverBackgroundZonesSchema = z.object({
  /** Last target chosen in the editor; the per-zone values are authoritative. */
  target: coverBackgroundTargetSchema.default("whole"),
  back: backgroundSchema.optional(),
  spine: backgroundSchema.optional(),
  front: backgroundSchema.optional(),
});

export const pageSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().max(80).optional(),
  endPaper: z.boolean().default(false),
  locked: z.boolean().default(false),
  /** Stable base-page key used by template variants and size-change mapping. */
  sourcePageKey: z.string().min(1).max(120).optional(),
});

export const spreadSchema = z.object({
  id: z.string().min(1).max(120),
  kind: z.enum(["interior", "cover"]).default("interior"),
  pages: z.array(pageSchema).min(1).max(3),
  background: backgroundSchema.default({ type: "color", color: "#fffaf4", opacity: 1 }),
  /** Cover only: optional backgrounds for the back, spine and front zones. */
  coverBackgrounds: coverBackgroundZonesSchema.optional(),
  elements: z.array(documentElementSchema).default([]),
  locked: z.boolean().default(false),
  spineWidthMm: z.number().min(0).max(100).optional(),
  layoutId: z.string().min(1).max(120).optional(),
  templateType: z
    .enum([
      "interior",
      "cover",
      "title",
      "hero",
      "grid",
      "caption",
      "quote",
      "closing",
      "back_cover",
      "custom",
    ])
    .default("interior"),
  repeatable: z.boolean().default(false),
  minRepeats: z.number().int().min(0).max(20).default(0),
  maxRepeats: z.number().int().min(1).max(20).default(1),
  optional: z.boolean().default(false),
});

export const productSchema = z.object({
  /** Catalog size id at creation time; product dimensions below are the snapshot. */
  size: z.string().min(1).max(64),
  binding: z.enum(["layflat", "hardcover", "wireo"]),
  coverType: z.enum(["softcover", "photo-wrap", "linen"]),
  pageCount: z.number().int().min(4).max(400),
  paper: z.string().min(1).max(120).default("Matte 170 gsm"),
  trimWidthMm: z.number().positive(),
  trimHeightMm: z.number().positive(),
  bleedMm: z.number().min(0).max(20),
  safeMm: z.number().min(0).max(40),
  gutterMm: z.number().min(0).max(40),
  /** Snapshot of catalog geometry at creation; catalog edits never alter a book. */
  sizeLabel: z.string().min(1).max(120).optional(),
  coverTurnInMm: z.number().min(0).max(40).optional(),
  boardOverhangMm: z.number().min(0).max(40).optional(),
  spineWidthMm: z.number().min(0).max(100).optional(),
  priceFactor: z.number().min(0).max(20).optional(),
  bindingLimits: z
    .record(
      z.string(),
      z.object({
        minPages: z.number().int().min(4).max(400),
        maxPages: z.number().int().min(4).max(400),
        pageStep: z.number().int().min(1).max(20),
      }),
    )
    .optional(),
});

export const textStyleOverridesSchema = z.object({
  fontFamily: z.string().min(1).max(120).optional(),
  fontFallbackFamily: z.string().min(1).max(120).nullable().optional(),
  fontSizePt: z.number().min(4).max(240).optional(),
  weight: z.number().int().min(100).max(900).optional(),
  italic: z.boolean().optional(),
  color: hexColorSchema.optional(),
  align: z.enum(["left", "center", "right", "justify"]).optional(),
  lineHeight: z.number().min(0.6).max(3).optional(),
  letterSpacingPt: z.number().min(-10).max(40).optional(),
  verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
  shadow: z.boolean().optional(),
  autoFit: z.boolean().optional(),
});

export const themeSchema = z.object({
  id: z.string().min(1).max(120),
  accentColors: z.array(hexColorSchema).min(2).max(3),
  fontPairing: z.object({
    display: z.string().min(1).max(120),
    body: z.string().min(1).max(120),
    /** Ethiopic-capable fallback used for Amharic text. */
    ethiopic: z.string().min(1).max(120).nullable().optional(),
  }),
  background: backgroundSchema.optional(),
  textStyles: z
    .object({
      title: textStyleOverridesSchema.optional(),
      subtitle: textStyleOverridesSchema.optional(),
      body: textStyleOverridesSchema.optional(),
      caption: textStyleOverridesSchema.optional(),
    })
    .optional(),
  stickerIds: z.array(z.string().min(1).max(120)).max(40).optional(),
  backgroundSet: z.array(backgroundSchema).max(20).optional(),
  defaultLook: photoAdjustmentsSchema.partial().optional(),
});

export const assetSchema = z.object({
  photoId: z.string().min(1),
  originalKey: z.string().max(500),
  editKey: z.string().max(500),
  previewKey: z.string().max(500).optional(),
  widthPx: z.number().int().positive(),
  heightPx: z.number().int().positive(),
  dpi: z.number().positive().optional(),
  exif: z.record(z.string(), z.unknown()).optional(),
  templateAssetId: z.string().min(1).max(120).nullable().optional(),
  /** Normalised face boxes (0..1). Null until Phase 6 face detection runs. */
  faceBoxes: z.array(faceBoxSchema).max(64).nullable().optional(),
});

export const milestoneSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(120),
  /** Number of history steps before this milestone was named. */
  step: z.number().int().min(0),
  at: z.string(),
});

export const templateDocumentInfoSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(120),
  version: z.number().int().positive().optional(),
  minPages: z.number().int().min(4).max(400).optional(),
  maxPages: z.number().int().min(4).max(400).optional(),
});

export const documentSchema = z.object({
  schemaVersion: z.literal(CURRENT_DOCUMENT_VERSION),
  id: z.string().min(1),
  projectId: z.string().min(1),
  revision: z.number().int().min(0).default(0),
  product: productSchema,
  theme: themeSchema,
  template: templateDocumentInfoSchema.optional(),
  cover: spreadSchema,
  spreads: z.array(spreadSchema).min(1),
  assets: z.record(z.string(), assetSchema).default({}),
  milestones: z.array(milestoneSchema).max(100).default([]),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

export type TextStyle = z.infer<typeof textStyleSchema>;
export type TemplatePhotoSlot = z.infer<typeof templatePhotoSlotSchema>;
export type TemplateTextSlot = z.infer<typeof templateTextSlotSchema>;
export type PhotoAdjustments = z.infer<typeof photoAdjustmentsSchema>;
export type Crop = z.infer<typeof cropSchema>;
export type ResizeConstraints = z.infer<typeof resizeConstraintsSchema>;
export interface RectLike {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type PhotoFrameElement = z.infer<typeof photoFrameSchema>;
export type TextElement = z.infer<typeof textElementSchema>;
export type ShapeElement = z.infer<typeof shapeElementSchema>;
export type StickerElement = z.infer<typeof stickerElementSchema>;
export type QrCodeElement = z.infer<typeof qrCodeElementSchema>;
export type DocumentElement = z.infer<typeof documentElementSchema>;
export type Background = z.infer<typeof backgroundSchema>;
export type CoverBackgroundTarget = z.infer<typeof coverBackgroundTargetSchema>;
export type CoverBackgroundZones = z.infer<typeof coverBackgroundZonesSchema>;
export type Page = z.infer<typeof pageSchema>;
export type Spread = z.infer<typeof spreadSchema>;
export type Product = z.infer<typeof productSchema>;
export type Theme = z.infer<typeof themeSchema>;
export type TemplateDocumentInfo = z.infer<typeof templateDocumentInfoSchema>;
export type FaceBox = z.infer<typeof faceBoxSchema>;
export type Asset = z.infer<typeof assetSchema>;
export type Milestone = z.infer<typeof milestoneSchema>;
export type PhotoBookDocument = z.infer<typeof documentSchema>;
export type AccentSlot = 0 | 1 | 2;

export function isPhotoFrame(element: DocumentElement): element is PhotoFrameElement {
  return element.type === "photo-frame";
}
