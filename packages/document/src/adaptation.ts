import {
  adaptLayout,
  layoutsFor,
  type AdaptedLayout,
  type LayoutDefinition,
} from "@photobook/layout";
import {
  getBinding,
  getProductRules,
  minimumSpineTextWidthMm,
  type ProductConfig,
  type ProductRules,
} from "@photobook/projects";

import { clampCrop, faceCropStatus, frameImageGeometry } from "./crop";
import {
  CURRENT_DOCUMENT_VERSION,
  documentSchema,
  type Asset,
  type Crop,
  type DocumentElement,
  type FaceBox,
  type PhotoBookDocument,
  type PhotoFrameElement,
  type Product,
  type RectLike,
  type ResizeConstraints,
  type Spread,
} from "./types";
import { coverGeometry, productFromConfig } from "./units";

export type AdaptationTier = "uniform" | "constraint" | "relayout";
export type AdaptationSeverity = "info" | "warning" | "error";

export interface AdaptationIssue {
  code: string;
  severity: AdaptationSeverity;
  path: string;
  message: string;
  elementId?: string;
  spreadId?: string;
}

export interface AdaptationEndpoint {
  key: string;
  label: string;
  binding: string;
  cover: string;
  pageCount: number;
  trimWidthMm: number;
  trimHeightMm: number;
  safeMm: number;
  gutterMm: number;
  spineWidthMm: number;
}

export interface ElementAdaptationReport {
  elementId: string;
  spreadId: string;
  type: DocumentElement["type"];
  action: "scaled" | "constrained" | "relaid-out" | "unchanged";
  before: RectLike;
  after: RectLike;
  scaleX: number;
  scaleY: number;
  fontSizeScale: number;
  constraintsSatisfied: boolean;
  cropAdjusted: boolean;
  faceSafe: boolean | null;
  issues: AdaptationIssue[];
}

export interface AdaptationMetrics {
  aspectDelta: number;
  scaleX: number;
  scaleY: number;
  uniformScale: number | null;
  typographyScale: number;
  safeMarginMm: number;
  marginDeltaMm: number;
  spineDeltaMm: number;
  spreadWideFrames: number;
  faceCount: number;
  faceSafeCount: number;
  cropsAdjusted: number;
  constraintViolations: number;
}

export interface AdaptationQuality {
  score: number;
  label: "excellent" | "good" | "fair" | "poor";
  errors: number;
  warnings: number;
  info: number;
}

export interface AdaptationReport {
  version: 1;
  status: "adapted" | "rejected";
  tier: AdaptationTier | null;
  deterministic: true;
  source: AdaptationEndpoint;
  target: AdaptationEndpoint;
  selectedLayoutIds: string[];
  metrics: AdaptationMetrics;
  quality: AdaptationQuality;
  issues: AdaptationIssue[];
  elements: ElementAdaptationReport[];
}

export interface AdaptDocumentResult {
  document: PhotoBookDocument;
  report: AdaptationReport;
}

export interface AdaptDocumentOptions {
  rules?: ProductRules;
  /** Prefer this library layout when a spread has to be re-laid out. */
  layoutId?: string;
  /** Relative aspect delta below which the uniform tier is tried. */
  aspectTolerance?: number;
}

export interface AdaptPhotoCropInput {
  crop: Crop;
  imageWidthPx: number;
  imageHeightPx: number;
  sourceFrameWidthMm: number;
  sourceFrameHeightMm: number;
  targetFrameWidthMm: number;
  targetFrameHeightMm: number;
  faceBoxes?: FaceBox[] | null | undefined;
}

export interface AdaptPhotoCropResult {
  crop: Crop;
  adjusted: boolean;
  faceCount: number;
  faceSafeCount: number;
  issues: AdaptationIssue[];
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rectOf(element: Pick<DocumentElement, "x" | "y" | "w" | "h">): RectLike {
  return { x: round(element.x), y: round(element.y), w: round(element.w), h: round(element.h) };
}

function effectiveConstraints(
  element: DocumentElement,
): Required<
  Pick<ResizeConstraints, "preserveAspectRatio" | "allowScale" | "allowRelayout" | "anchor">
> &
  Pick<ResizeConstraints, "minWidthMm" | "minHeightMm" | "maxWidthMm" | "maxHeightMm"> {
  const constraints = element.resizeConstraints;
  return {
    minWidthMm: constraints?.minWidthMm,
    minHeightMm: constraints?.minHeightMm,
    maxWidthMm: constraints?.maxWidthMm,
    maxHeightMm: constraints?.maxHeightMm,
    preserveAspectRatio:
      constraints?.preserveAspectRatio ?? (element.type !== "photo-frame" ? true : false),
    allowScale: constraints?.allowScale ?? true,
    allowRelayout: constraints?.allowRelayout ?? true,
    anchor: constraints?.anchor ?? "center",
  };
}

function alignOffset(free: number, anchor: "start" | "center" | "end"): number {
  if (anchor === "start") return 0;
  if (anchor === "end") return free;
  return free / 2;
}

function productSpineWidth(product: Product, rules: ProductRules): number {
  if (typeof product.spineWidthMm === "number") return product.spineWidthMm;
  return getBinding(product.binding, rules).spineWidthMm ?? 0;
}

function endpoint(product: Product, rules: ProductRules): AdaptationEndpoint {
  return {
    key: product.size,
    label: product.sizeLabel ?? product.size,
    binding: product.binding,
    cover: product.coverType,
    pageCount: product.pageCount,
    trimWidthMm: product.trimWidthMm,
    trimHeightMm: product.trimHeightMm,
    safeMm: product.safeMm,
    gutterMm: product.gutterMm,
    spineWidthMm: productSpineWidth(product, rules),
  };
}

/**
 * Piecewise-linear axis map. The outer [0, margin] and [size-margin, size]
 * bands map to the target's physical margin; the content band scales linearly.
 */
function mapAxis(
  value: number,
  sourceSize: number,
  targetSize: number,
  sourceMargin: number,
  targetMargin: number,
): number {
  const source = Math.max(0.01, sourceSize);
  const target = Math.max(0.01, targetSize);
  const sm = clamp(sourceMargin, 0, source / 2);
  const tm = clamp(targetMargin, 0, target / 2);
  const sourcePoints = [0, sm, source - sm, source];
  const targetPoints = [0, tm, target - tm, target];

  if (value <= 0) {
    const segment = sourcePoints[1]! - sourcePoints[0]!;
    const slope = segment > 1e-9 ? (targetPoints[1]! - targetPoints[0]!) / segment : 1;
    return value * slope;
  }
  if (value >= source) {
    const segment = sourcePoints[3]! - sourcePoints[2]!;
    const slope = segment > 1e-9 ? (targetPoints[3]! - targetPoints[2]!) / segment : 1;
    return target + (value - source) * slope;
  }
  for (let index = 0; index < 3; index += 1) {
    const start = sourcePoints[index]!;
    const end = sourcePoints[index + 1]!;
    const span = end - start;
    if (span <= 1e-9) continue;
    if (value >= start - 1e-9 && value <= end + 1e-9) {
      const ratio = clamp((value - start) / span, 0, 1);
      return targetPoints[index]! + ratio * (targetPoints[index + 1]! - targetPoints[index]!);
    }
  }
  return (value / source) * target;
}

interface UniformMap {
  scale: number;
  x: (value: number) => number;
  y: (value: number) => number;
}

function createUniformMap(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  sourceMargin: number,
  targetMargin: number,
  scale: number,
): UniformMap {
  const axis = (
    value: number,
    sourceSize: number,
    targetSize: number,
    sm: number,
    tm: number,
  ): number => {
    const sourceContent = Math.max(0.01, sourceSize - sm * 2);
    const targetContent = Math.max(0.01, targetSize - tm * 2);
    const scaled = sourceContent * scale;
    const start = tm + (targetContent - scaled) / 2;
    if (value <= 0) return value * (sm > 1e-9 ? tm / sm : 1);
    if (value < sm) return (value / sm) * tm;
    if (value <= sourceSize - sm) {
      return start + (value - sm) * scale;
    }
    if (value <= sourceSize) {
      const endContent = start + scaled;
      return endContent + ((value - (sourceSize - sm)) / sm) * (targetSize - tm - endContent);
    }
    return targetSize + (value - sourceSize) * (sm > 1e-9 ? tm / sm : 1);
  };
  return {
    scale,
    x: (value) => axis(value, sourceWidth, targetWidth, sourceMargin, targetMargin),
    y: (value) => axis(value, sourceHeight, targetHeight, sourceMargin, targetMargin),
  };
}

interface PiecewiseMap {
  x: (value: number) => number;
  y: (value: number) => number;
}

function createConstraintMap(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  sourceMargin: number,
  targetMargin: number,
): PiecewiseMap {
  return {
    x: (value) => mapAxis(value, sourceWidth, targetWidth, sourceMargin, targetMargin),
    y: (value) => mapAxis(value, sourceHeight, targetHeight, sourceMargin, targetMargin),
  };
}

function mapRect(
  rect: RectLike,
  map: { x: (value: number) => number; y: (value: number) => number },
): RectLike {
  const x1 = map.x(rect.x);
  const x2 = map.x(rect.x + rect.w);
  const y1 = map.y(rect.y);
  const y2 = map.y(rect.y + rect.h);
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.max(0.01, Math.abs(x2 - x1)),
    h: Math.max(0.01, Math.abs(y2 - y1)),
  };
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface ConstrainResult {
  rect: RectLike;
  satisfied: boolean;
  clamped: boolean;
  issues: AdaptationIssue[];
}

function makeIssue(
  code: string,
  severity: AdaptationSeverity,
  path: string,
  message: string,
  elementId?: string,
  spreadId?: string,
): AdaptationIssue {
  return {
    code,
    severity,
    path,
    message,
    ...(elementId === undefined ? {} : { elementId }),
    ...(spreadId === undefined ? {} : { spreadId }),
  };
}

function constrainRect(
  element: DocumentElement,
  mapped: RectLike,
  sourceRect: RectLike,
  bounds: Bounds,
  path: string,
  spreadId: string,
  options: { onlyCheck?: boolean } = {},
): ConstrainResult {
  const constraints = effectiveConstraints(element);
  const issues: AdaptationIssue[] = [];
  let clamped = false;
  let unsatisfied = false;
  let x = mapped.x;
  let y = mapped.y;
  let w = mapped.w;
  let h = mapped.h;

  if (!constraints.allowScale) {
    w = sourceRect.w;
    h = sourceRect.h;
    x = mapped.x + alignOffset(Math.max(0, mapped.w - w), constraints.anchor);
    y = mapped.y + alignOffset(Math.max(0, mapped.h - h), constraints.anchor);
    if (Math.abs(w - mapped.w) > 0.01 || Math.abs(h - mapped.h) > 0.01) clamped = true;
  } else if (constraints.preserveAspectRatio) {
    const sourceRatio = sourceRect.w / Math.max(0.01, sourceRect.h);
    const fitScale = Math.min(mapped.w / sourceRect.w, mapped.h / sourceRect.h);
    let scale = fitScale;
    const minScale = Math.max(
      constraints.minWidthMm === undefined ? 0 : constraints.minWidthMm / sourceRect.w,
      constraints.minHeightMm === undefined ? 0 : constraints.minHeightMm / sourceRect.h,
    );
    const maxScale = Math.min(
      constraints.maxWidthMm === undefined ? Infinity : constraints.maxWidthMm / sourceRect.w,
      constraints.maxHeightMm === undefined ? Infinity : constraints.maxHeightMm / sourceRect.h,
    );
    if (minScale > maxScale + 1e-9) {
      unsatisfied = true;
      issues.push(
        makeIssue(
          "constraint-conflict",
          "warning",
          path,
          `Minimum size exceeds maximum size for ${element.id}.`,
          element.id,
          spreadId,
        ),
      );
      scale = maxScale;
    } else {
      const nextScale = clamp(scale, minScale, maxScale);
      if (Math.abs(nextScale - scale) > 1e-6) clamped = true;
      scale = nextScale;
    }
    w = sourceRect.w * scale;
    h = sourceRect.h * scale;
    // Preserve the mapped box centre/anchor, not the source ratio's old top-left.
    x = mapped.x + alignOffset(mapped.w - w, constraints.anchor);
    y = mapped.y + alignOffset(mapped.h - h, constraints.anchor);
    void sourceRatio;
  } else {
    const minW = constraints.minWidthMm;
    const maxW = constraints.maxWidthMm;
    const minH = constraints.minHeightMm;
    const maxH = constraints.maxHeightMm;
    if (minW !== undefined && maxW !== undefined && minW > maxW) {
      unsatisfied = true;
      issues.push(
        makeIssue(
          "constraint-conflict",
          "warning",
          path,
          `Minimum width exceeds maximum width for ${element.id}.`,
          element.id,
          spreadId,
        ),
      );
    }
    if (minH !== undefined && maxH !== undefined && minH > maxH) {
      unsatisfied = true;
      issues.push(
        makeIssue(
          "constraint-conflict",
          "warning",
          path,
          `Minimum height exceeds maximum height for ${element.id}.`,
          element.id,
          spreadId,
        ),
      );
    }
    const nextW = clamp(w, minW ?? 0, maxW ?? Infinity);
    const nextH = clamp(h, minH ?? 0, maxH ?? Infinity);
    if (Math.abs(nextW - w) > 0.01 || Math.abs(nextH - h) > 0.01) clamped = true;
    // Keep the mapped centre when clamping dimensions.
    x += (w - nextW) / 2;
    y += (h - nextH) / 2;
    w = nextW;
    h = nextH;
  }

  const eps = 0.05;
  const outOfBounds =
    x < bounds.minX - eps ||
    y < bounds.minY - eps ||
    x + w > bounds.maxX + eps ||
    y + h > bounds.maxY + eps;
  if (outOfBounds) {
    unsatisfied = true;
    issues.push(
      makeIssue(
        "constraint-out-of-bounds",
        "warning",
        path,
        `${element.id} extends outside the printable area after adaptation.`,
        element.id,
        spreadId,
      ),
    );
  }
  if (clamped && !options.onlyCheck) {
    issues.push(
      makeIssue(
        "constraint-clamped",
        "info",
        path,
        `${element.id} was adjusted to satisfy its resize constraints.`,
        element.id,
        spreadId,
      ),
    );
  }
  return {
    rect: { x: round(x), y: round(y), w: round(w), h: round(h) },
    satisfied: !unsatisfied,
    clamped,
    issues,
  };
}

function scaleElementStyle(
  element: DocumentElement,
  scale: number,
): { element: DocumentElement; fontScale: number } {
  const next = clone(element);
  const fontScale = scale;
  if (next.type === "text") {
    next.style.fontSizePt = round(clamp(next.style.fontSizePt * scale, 4, 240), 2);
    next.style.letterSpacingPt = round(next.style.letterSpacingPt * scale, 2);
  }
  if (next.type === "photo-frame") {
    next.border.widthMm = round(next.border.widthMm * scale, 2);
  }
  if (next.type === "shape") {
    next.strokeWidthMm = round(next.strokeWidthMm * scale, 2);
    next.radiusMm = round(clamp(next.radiusMm * scale, 0, 80), 2);
  }
  return { element: next, fontScale };
}

function faceBoundsInFrame(
  crop: Crop,
  asset: Pick<Asset, "widthPx" | "heightPx">,
  frameWidthMm: number,
  frameHeightMm: number,
  face: FaceBox,
): { x: number; y: number; w: number; h: number } {
  const geometry = frameImageGeometry({
    imageWidthPx: asset.widthPx,
    imageHeightPx: asset.heightPx,
    frameWidth: frameWidthMm,
    frameHeight: frameHeightMm,
    crop,
  });
  const cos = Math.cos(geometry.angleRadians);
  const sin = Math.sin(geometry.angleRadians);
  const x = crop.flipX ? 1 - (face.x + face.w) : face.x;
  const y = crop.flipY ? 1 - (face.y + face.h) : face.y;
  const corners = [
    [x, y],
    [x + face.w, y],
    [x + face.w, y + face.h],
    [x, y + face.h],
  ] as const;
  const points = corners.map(([nx, ny]) => {
    const localX = geometry.imageX + nx * geometry.imageWidth;
    const localY = geometry.imageY + ny * geometry.imageHeight;
    return {
      x: geometry.offsetX + cos * localX - sin * localY,
      y: geometry.offsetY + sin * localX + cos * localY,
    };
  });
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  const right = Math.max(...points.map((point) => point.x));
  const bottom = Math.max(...points.map((point) => point.y));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

function faceVisibleInFrame(
  crop: Crop,
  asset: Pick<Asset, "widthPx" | "heightPx">,
  frameWidthMm: number,
  frameHeightMm: number,
  face: FaceBox,
): boolean {
  if (!faceCropStatus(crop, [face]).containsFace) return false;
  const box = faceBoundsInFrame(crop, asset, frameWidthMm, frameHeightMm, face);
  const eps = 0.05;
  return (
    box.x >= -frameWidthMm / 2 - eps &&
    box.y >= -frameHeightMm / 2 - eps &&
    box.x + box.w <= frameWidthMm / 2 + eps &&
    box.y + box.h <= frameHeightMm / 2 + eps
  );
}

/**
 * Adapt a photo's crop so faces that were visible in the source frame stay
 * inside the target frame. Faces intentionally cropped out are left alone.
 */
export function adaptPhotoCrop(input: AdaptPhotoCropInput): AdaptPhotoCropResult {
  const imageWidthPx = Math.max(1, input.imageWidthPx);
  const imageHeightPx = Math.max(1, input.imageHeightPx);
  const sourceFrameWidth = Math.max(0.01, input.sourceFrameWidthMm);
  const sourceFrameHeight = Math.max(0.01, input.sourceFrameHeightMm);
  const targetFrameWidth = Math.max(0.01, input.targetFrameWidthMm);
  const targetFrameHeight = Math.max(0.01, input.targetFrameHeightMm);
  const current = clampCrop(input.crop);
  const faces = (input.faceBoxes ?? []).filter(
    (face) => face.w > 0 && face.h > 0 && face.x >= 0 && face.y >= 0,
  );
  const asset = { widthPx: imageWidthPx, heightPx: imageHeightPx };
  const requiredFaces = faces.filter((face) =>
    faceVisibleInFrame(current, asset, sourceFrameWidth, sourceFrameHeight, face),
  );
  const safe = (crop: Crop) =>
    requiredFaces.filter((face) =>
      faceVisibleInFrame(crop, asset, targetFrameWidth, targetFrameHeight, face),
    ).length;

  if (requiredFaces.length === 0) {
    return {
      crop: current,
      adjusted: false,
      faceCount: 0,
      faceSafeCount: 0,
      issues: [],
    };
  }
  if (safe(current) === requiredFaces.length) {
    return {
      crop: current,
      adjusted: false,
      faceCount: requiredFaces.length,
      faceSafeCount: requiredFaces.length,
      issues: [],
    };
  }

  const imageAspect = imageWidthPx / imageHeightPx;
  const targetAspect = targetFrameWidth / targetFrameHeight;
  const ratio = targetAspect / imageAspect; // desired crop width / height in normalised coords
  const zoom = Math.max(1, current.zoom);
  const visible = {
    x: current.x + (current.w * (1 - 1 / zoom)) / 2,
    y: current.y + (current.h * (1 - 1 / zoom)) / 2,
    w: current.w / zoom,
    h: current.h / zoom,
  };
  const padding = 0.04;
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const face of requiredFaces) {
    minX = Math.min(minX, face.x - padding);
    minY = Math.min(minY, face.y - padding);
    maxX = Math.max(maxX, face.x + face.w + padding);
    maxY = Math.max(maxY, face.y + face.h + padding);
  }
  minX = clamp(minX, 0, 1);
  minY = clamp(minY, 0, 1);
  maxX = clamp(maxX, 0, 1);
  maxY = clamp(maxY, 0, 1);
  const faceSpanW = Math.max(0.01, maxX - minX);
  const faceSpanH = Math.max(0.01, maxY - minY);
  const minW = Math.max(faceSpanW, faceSpanH * ratio);
  const idealW = Math.sqrt(Math.max(0.0001, visible.w * visible.h) * ratio);
  let w = Math.min(1, Math.max(idealW, minW));
  let h = w / ratio;
  if (h > 1) {
    h = 1;
    w = ratio;
  }
  if (w > 1) {
    w = 1;
    h = 1 / ratio;
  }
  w = clamp(w, 0.01, 1);
  h = clamp(h, 0.01, 1);

  const idealX = visible.x + (visible.w - w) / 2;
  const idealY = visible.y + (visible.h - h) / 2;
  const place = (
    ideal: number,
    cropSize: number,
    paddedMin: number,
    paddedMax: number,
    faces: FaceBox[],
    axis: "x" | "y",
  ): number => {
    const preferredMin = Math.max(0, paddedMax - cropSize);
    const preferredMax = Math.min(1 - cropSize, paddedMin);
    if (preferredMin <= preferredMax + 1e-9) {
      return clamp(ideal, preferredMin, preferredMax);
    }
    const actualMin = Math.min(...faces.map((face) => face[axis]));
    const actualMax = Math.max(
      ...faces.map((face) => face[axis] + (axis === "x" ? face.w : face.h)),
    );
    const requiredMin = Math.max(0, actualMax - cropSize);
    const requiredMax = Math.min(1 - cropSize, actualMin);
    if (requiredMin <= requiredMax + 1e-9) {
      return clamp(ideal, requiredMin, requiredMax);
    }
    // Even the bare faces cannot all fit in this aspect; keep their centre.
    return clamp((actualMin + actualMax - cropSize) / 2, 0, 1 - cropSize);
  };
  const x = place(idealX, w, minX, maxX, requiredFaces, "x");
  const y = place(idealY, h, minY, maxY, requiredFaces, "y");
  const adapted = clampCrop({
    ...current,
    x,
    y,
    w,
    h,
    zoom: 1,
    panX: 0.5,
    panY: 0.5,
  });
  const faceSafeCount = safe(adapted);
  const issues: AdaptationIssue[] = [];
  if (faceSafeCount < requiredFaces.length) {
    issues.push({
      code: "face-crop-risk",
      severity: "warning",
      path: "crop",
      message: `${requiredFaces.length - faceSafeCount} face(s) could not be kept fully inside the adapted frame.`,
    });
  }
  return {
    crop: adapted,
    adjusted:
      Math.abs(adapted.x - current.x) > 1e-6 ||
      Math.abs(adapted.y - current.y) > 1e-6 ||
      Math.abs(adapted.w - current.w) > 1e-6 ||
      Math.abs(adapted.h - current.h) > 1e-6 ||
      Math.abs(adapted.zoom - current.zoom) > 1e-6,
    faceCount: requiredFaces.length,
    faceSafeCount,
    issues,
  };
}

function isSpreadWide(element: DocumentElement, spreadWidth: number, pages: number): boolean {
  if (pages < 2) return false;
  const fold = spreadWidth / 2;
  return element.x < fold - 0.001 && element.x + element.w > fold + 0.001;
}

function coverZoneMap(
  source: ReturnType<typeof coverGeometry>,
  target: ReturnType<typeof coverGeometry>,
): { x: (value: number) => number; y: (value: number) => number } {
  const sourceSpineStart = source.spineRect.x;
  const sourceSpineEnd = source.spineRect.x + source.spineRect.width;
  const sourceBackStart = source.backRect.x;
  const sourceBackEnd = source.backRect.x + source.backRect.width;
  const sourceFrontStart = source.frontRect.x;
  const sourceFrontEnd = source.frontRect.x + source.frontRect.width;
  const targetSpineStart = target.spineRect.x;
  const targetSpineEnd = target.spineRect.x + target.spineRect.width;

  const mapRange = (value: number, s0: number, s1: number, t0: number, t1: number): number => {
    const span = s1 - s0;
    if (span <= 1e-9) return t0;
    return t0 + clamp((value - s0) / span, 0, 1) * (t1 - t0);
  };

  const x = (value: number): number => {
    if (value <= sourceBackStart) {
      return mapRange(value, 0, sourceBackStart, 0, target.backRect.x);
    }
    if (value <= sourceBackEnd) {
      return mapRange(
        value,
        sourceBackStart,
        sourceBackEnd,
        target.backRect.x,
        target.backRect.x + target.backRect.width,
      );
    }
    if (sourceSpineEnd > sourceSpineStart + 1e-9 && value <= sourceSpineEnd) {
      return mapRange(value, sourceSpineStart, sourceSpineEnd, targetSpineStart, targetSpineEnd);
    }
    if (value <= sourceFrontEnd) {
      return mapRange(
        value,
        sourceFrontStart,
        sourceFrontEnd,
        target.frontRect.x,
        target.frontRect.x + target.frontRect.width,
      );
    }
    return mapRange(
      value,
      sourceFrontEnd,
      source.widthMm,
      target.frontRect.x + target.frontRect.width,
      target.widthMm,
    );
  };
  return {
    x,
    y: (value) =>
      mapAxis(value, source.heightMm, target.heightMm, source.backRect.y, target.backRect.y),
  };
}

function findLayout(
  spread: Spread,
  eligiblePhotoCount: number,
  target: Product,
  rules: ProductRules,
  preferredLayoutId?: string,
): LayoutDefinition | null {
  void rules;
  const kind = spread.pages.length === 1 ? "one-page" : "spread";
  const photoCount = Math.max(1, eligiblePhotoCount);
  const preferred = preferredLayoutId ?? spread.layoutId;
  if (preferred) {
    const byId = layoutsFor({ kind, photoCount }).find((layout) => layout.id === preferred);
    if (byId) return byId;
  }
  const orientation: "portrait" | "landscape" | "square" =
    target.trimWidthMm > target.trimHeightMm
      ? "landscape"
      : target.trimWidthMm < target.trimHeightMm
        ? "portrait"
        : "square";
  const candidates = layoutsFor({ kind, photoCount }).sort((left, right) => {
    const rank = (layout: LayoutDefinition) => {
      if (layout.orientation === orientation) return 0;
      if (layout.orientation === "any" || layout.orientation === "mixed") return 1;
      if (layout.orientation === "square" && orientation === "square") return 0;
      return 2;
    };
    return rank(left) - rank(right) || left.id.localeCompare(right.id);
  });
  return candidates[0] ?? null;
}

function makeElementReport(
  element: DocumentElement,
  spreadId: string,
  action: ElementAdaptationReport["action"],
  before: RectLike,
  after: RectLike,
  scaleX: number,
  scaleY: number,
  fontScale: number,
  constraintsSatisfied: boolean,
  issues: AdaptationIssue[],
): ElementAdaptationReport {
  return {
    elementId: element.id,
    spreadId,
    type: element.type,
    action,
    before,
    after,
    scaleX: round(scaleX, 4),
    scaleY: round(scaleY, 4),
    fontSizeScale: round(fontScale, 4),
    constraintsSatisfied,
    cropAdjusted: false,
    faceSafe: null,
    issues,
  };
}

interface SpreadAdaptation {
  spreads: Spread[];
  elements: ElementAdaptationReport[];
  issues: AdaptationIssue[];
  failures: Array<{
    elementId: string;
    spreadId: string;
    canRelayout: boolean;
    path: string;
    message: string;
  }>;
  spreadWideFrames: number;
  selectedLayoutIds: string[];
  missingRelayout: boolean;
}

interface TierContext {
  document: PhotoBookDocument;
  target: Product;
  rules: ProductRules;
  tier: "uniform" | "constraint" | "relayout";
  preferredLayoutId?: string | undefined;
  // geometry inputs
  sourceSpreadWidth: number;
  sourceSpreadHeight: number;
  targetSpreadWidth: number;
  targetSpreadHeight: number;
  sourceSafe: number;
  targetSafe: number;
  sourceBleed: number;
  targetBleed: number;
  sourceSpine: number;
  targetSpine: number;
  uniformMap: UniformMap | null;
  constraintMap: PiecewiseMap;
  typographyScale: number;
}

function adaptInterior(
  context: TierContext,
  layoutMode: "uniform" | "constraint" | "relayout",
): SpreadAdaptation {
  const {
    document,
    target,
    rules,
    sourceSpreadWidth,
    targetSpreadWidth,
    targetSpreadHeight,
    targetSafe,
    targetBleed,
  } = context;
  const spreads: Spread[] = [];
  const elements: ElementAdaptationReport[] = [];
  const issues: AdaptationIssue[] = [];
  const failures: SpreadAdaptation["failures"] = [];
  const selectedLayoutIds: string[] = [];
  let spreadWideFrames = 0;
  let missingRelayout = false;
  const pages = getBinding(document.product.binding, rules).pageModel === "single" ? 1 : 2;
  const bounds: Bounds = {
    minX: -targetBleed,
    minY: -targetBleed,
    maxX: targetSpreadWidth + targetBleed,
    maxY: targetSpreadHeight + targetBleed,
  };
  const map =
    layoutMode === "uniform" && context.uniformMap ? context.uniformMap : context.constraintMap;
  const styleScale =
    layoutMode === "uniform" && context.uniformMap
      ? context.uniformMap.scale
      : context.typographyScale;

  for (const originalSpread of document.spreads) {
    const spread = clone(originalSpread);
    const pathPrefix = `${spread.id}`;
    const mappedById = new Map<string, { rect: RectLike; constrained: ConstrainResult }>();
    for (const original of originalSpread.elements) {
      const before = rectOf(original);
      const mappedRect = mapRect(before, map);
      const constrained = constrainRect(
        original,
        mappedRect,
        before,
        bounds,
        `${pathPrefix}.elements.${original.id}`,
        spread.id,
      );
      mappedById.set(original.id, { rect: constrained.rect, constrained });
    }

    if (layoutMode === "relayout") {
      const eligiblePhotos = spread.elements.filter(
        (element) => element.type === "photo-frame" && effectiveConstraints(element).allowRelayout,
      );
      const textElements = spread.elements.filter(
        (element) => element.type === "text" && effectiveConstraints(element).allowRelayout,
      );
      const layout =
        eligiblePhotos.length > 0
          ? findLayout(spread, eligiblePhotos.length, target, rules, context.preferredLayoutId)
          : null;
      if (eligiblePhotos.length > 0 && !layout) {
        missingRelayout = true;
        issues.push(
          makeIssue(
            "no-relayout-layout",
            "warning",
            pathPrefix,
            `No library layout with ${eligiblePhotos.length} photo frame(s) is available for ${spread.id}; kept the constrained layout.`,
            undefined,
            spread.id,
          ),
        );
      }
      if (layout) {
        selectedLayoutIds.push(layout.id);
        spread.layoutId = layout.id;
        const adapted: AdaptedLayout = adaptLayout(layout, {
          widthMm: targetSpreadWidth,
          heightMm: targetSpreadHeight,
          marginMm: Math.min(targetSafe, targetSpreadWidth / 2, targetSpreadHeight / 2),
        });
        const photoFrames = adapted.frames;
        eligiblePhotos.forEach((element, index) => {
          const frame = photoFrames[index];
          if (!frame) return;
          mappedById.set(element.id, {
            rect: { x: frame.xMm, y: frame.yMm, w: frame.wMm, h: frame.hMm },
            constrained: {
              rect: { x: frame.xMm, y: frame.yMm, w: frame.wMm, h: frame.hMm },
              satisfied: true,
              clamped: false,
              issues: [],
            },
          });
        });
        const slots = adapted.textSlots;
        const orderedText = textElements
          .slice()
          .sort((left, right) => left.z - right.z || left.id.localeCompare(right.id));
        orderedText.forEach((element, index) => {
          const slot = slots[index];
          if (!slot) return;
          mappedById.set(element.id, {
            rect: { x: slot.xMm, y: slot.yMm, w: slot.wMm, h: slot.hMm },
            constrained: {
              rect: { x: slot.xMm, y: slot.yMm, w: slot.wMm, h: slot.hMm },
              satisfied: true,
              clamped: false,
              issues: [],
            },
          });
        });
      }
    }

    const nextElements: DocumentElement[] = [];
    for (const original of originalSpread.elements) {
      const before = rectOf(original);
      const entry = mappedById.get(original.id)!;

      let rect = entry.rect;
      let constrained = entry.constrained;
      if (layoutMode === "relayout") {
        // Re-check relaid-out frames against constraints and boundaries.
        const after = constrainRect(
          original,
          rect,
          before,
          bounds,
          `${pathPrefix}.elements.${original.id}`,
          spread.id,
        );
        rect = after.rect;
        constrained = after;
      }
      const scaled = scaleElementStyle(original, styleScale);
      const nextElement = scaled.element;
      nextElement.x = rect.x;
      nextElement.y = rect.y;
      nextElement.w = rect.w;
      nextElement.h = rect.h;
      if (!constrained.satisfied) {
        const constraints = effectiveConstraints(original);
        failures.push({
          elementId: original.id,
          spreadId: spread.id,
          canRelayout: constraints.allowRelayout,
          path: `${pathPrefix}.elements.${original.id}`,
          message: `${original.id} could not satisfy its resize constraints at ${target.size}.`,
        });
      }
      const elementIssues = constrained.issues.map((issue) => ({
        ...issue,
        path: `${pathPrefix}.elements.${original.id}`,
        elementId: original.id,
        spreadId: spread.id,
      }));
      let action: ElementAdaptationReport["action"] =
        layoutMode === "uniform"
          ? "scaled"
          : layoutMode === "constraint"
            ? constrained.clamped
              ? "constrained"
              : "scaled"
            : "relaid-out";
      if (
        Math.abs(rect.x - before.x) < 1e-6 &&
        Math.abs(rect.y - before.y) < 1e-6 &&
        Math.abs(rect.w - before.w) < 1e-6 &&
        Math.abs(rect.h - before.h) < 1e-6 &&
        Math.abs(styleScale - 1) < 1e-6 &&
        !constrained.clamped
      ) {
        action = "unchanged";
      }
      if (isSpreadWide(original, sourceSpreadWidth, pages) && pages >= 2) {
        spreadWideFrames += 1;
        issues.push(
          makeIssue(
            "spread-wide-frame-preserved",
            "info",
            `${pathPrefix}.elements.${original.id}`,
            `Spread-wide frame ${original.id} remains one element across the fold.`,
            original.id,
            spread.id,
          ),
        );
      }
      nextElements.push(nextElement);
      elements.push(
        makeElementReport(
          nextElement,
          spread.id,
          action,
          before,
          rect,
          rect.w / before.w,
          rect.h / before.h,
          scaled.fontScale,
          constrained.satisfied,
          elementIssues,
        ),
      );
    }
    spread.elements = nextElements;
    spreads.push(spread);
  }
  return {
    spreads,
    elements,
    issues,
    failures,
    spreadWideFrames,
    selectedLayoutIds,
    missingRelayout,
  };
}

function adaptCover(
  document: PhotoBookDocument,
  target: Product,
  rules: ProductRules,
  targetSpineWidth: number,
): {
  cover: Spread;
  elements: ElementAdaptationReport[];
  issues: AdaptationIssue[];
  spineDeltaMm: number;
  failures: Array<{
    elementId: string;
    spreadId: string;
    canRelayout: boolean;
    path: string;
    message: string;
  }>;
} {
  const sourceGeometry = coverGeometry(document);
  const targetDoc = {
    ...document,
    product: { ...target, spineWidthMm: targetSpineWidth },
    cover: { ...document.cover, spineWidthMm: targetSpineWidth },
  };
  const targetGeometry = coverGeometry(targetDoc);
  const map = coverZoneMap(sourceGeometry, targetGeometry);
  const cover = clone(document.cover);
  cover.spineWidthMm = targetSpineWidth;
  const issues: AdaptationIssue[] = [];
  const elements: ElementAdaptationReport[] = [];
  const failures: Array<{
    elementId: string;
    spreadId: string;
    canRelayout: boolean;
    path: string;
    message: string;
  }> = [];
  const sourceSpineWidth = sourceGeometry.spineWidthMm;
  const targetSpine = targetGeometry.spineWidthMm;
  const spineDeltaMm = round(targetSpine - sourceSpineWidth);
  if (Math.abs(spineDeltaMm) > 0.01) {
    issues.push(
      makeIssue(
        "cover-spine-adapted",
        "info",
        "cover.spineWidthMm",
        `Cover spine adapted from ${round(sourceSpineWidth)} mm to ${round(targetSpine)} mm.`,
        undefined,
        cover.id,
      ),
    );
  }
  const sourceScaleY = targetGeometry.heightMm / Math.max(0.01, sourceGeometry.heightMm);
  const sourceScaleX =
    targetGeometry.frontRect.width / Math.max(0.01, sourceGeometry.frontRect.width);
  const styleScale = Math.sqrt(sourceScaleX * sourceScaleY);
  const bounds: Bounds = {
    minX: 0,
    minY: 0,
    maxX: targetGeometry.widthMm,
    maxY: targetGeometry.heightMm,
  };
  const minSpineTextWidth = minimumSpineTextWidthMm(rules);
  const sourceSpineStart = sourceGeometry.spineRect.x;
  const sourceSpineEnd = sourceGeometry.spineRect.x + sourceGeometry.spineRect.width;
  const sourceSpinePresent = sourceSpineWidth > 0.01;

  const nextElements: DocumentElement[] = [];
  for (const original of document.cover.elements) {
    const before = rectOf(original);
    const centerX = before.x + before.w / 2;
    const inSourceSpine =
      sourceSpinePresent && centerX >= sourceSpineStart - 0.01 && centerX <= sourceSpineEnd + 0.01;
    const mappedRect = mapRect(before, map);
    let rect = mappedRect;
    if (inSourceSpine && targetSpine <= 0.01) {
      // Wire-O has no spine: move spine-only elements onto the front cover.
      const maxWidth = Math.max(1, targetGeometry.frontRect.width - target.safeMm * 2);
      const width = clamp(before.w * styleScale, 1, maxWidth);
      rect = {
        x: round(targetGeometry.frontRect.x + target.safeMm + (maxWidth - width) / 2),
        y: mappedRect.y,
        w: round(width),
        h: mappedRect.h,
      };
      issues.push(
        makeIssue(
          "cover-spine-element-relocated",
          "warning",
          `cover.elements.${original.id}`,
          `Spine element ${original.id} was moved to the front cover because ${target.binding} has no spine.`,
          original.id,
          cover.id,
        ),
      );
    } else if (inSourceSpine && original.type === "text" && targetSpine < minSpineTextWidth) {
      issues.push(
        makeIssue(
          "spine-text-too-narrow",
          "warning",
          `cover.elements.${original.id}`,
          `Spine text ${original.id} is ${round(rect.w)} mm wide; the minimum is ${round(minSpineTextWidth)} mm.`,
          original.id,
          cover.id,
        ),
      );
    }
    const constrained = constrainRect(
      original,
      rect,
      before,
      bounds,
      `cover.elements.${original.id}`,
      cover.id,
    );
    rect = constrained.rect;
    if (!constrained.satisfied) {
      const constraints = effectiveConstraints(original);
      failures.push({
        elementId: original.id,
        spreadId: cover.id,
        canRelayout: constraints.allowRelayout,
        path: `cover.elements.${original.id}`,
        message: `${original.id} could not satisfy its resize constraints on the cover.`,
      });
    }
    const scaled = scaleElementStyle(original, styleScale);
    const nextElement = scaled.element;
    nextElement.x = rect.x;
    nextElement.y = rect.y;
    nextElement.w = rect.w;
    nextElement.h = rect.h;
    nextElements.push(nextElement);
    const elementIssues = constrained.issues.map((issue) => ({
      ...issue,
      path: `cover.elements.${original.id}`,
      elementId: original.id,
      spreadId: cover.id,
    }));
    elements.push(
      makeElementReport(
        nextElement,
        cover.id,
        constrained.clamped ? "constrained" : "scaled",
        before,
        rect,
        rect.w / before.w,
        rect.h / before.h,
        scaled.fontScale,
        constrained.satisfied,
        elementIssues,
      ),
    );
  }
  cover.elements = nextElements;
  return { cover, elements, issues, spineDeltaMm, failures };
}

function finalizePhotos(
  document: PhotoBookDocument,
  sourceDocument: PhotoBookDocument,
  elements: ElementAdaptationReport[],
): {
  document: PhotoBookDocument;
  elements: ElementAdaptationReport[];
  issues: AdaptationIssue[];
  faceCount: number;
  faceSafeCount: number;
  cropsAdjusted: number;
} {
  const next = clone(document);
  const byId = new Map<string, ElementAdaptationReport>();
  for (const report of elements) {
    byId.set(`${report.spreadId}:${report.elementId}`, report);
  }
  const issues: AdaptationIssue[] = [];
  let faceCount = 0;
  let faceSafeCount = 0;
  let cropsAdjusted = 0;
  const spreads = [next.cover, ...next.spreads];
  for (const spread of spreads) {
    for (const element of spread.elements) {
      if (element.type !== "photo-frame" || !element.photoId) continue;
      const asset = next.assets[element.photoId];
      if (!asset) continue;
      const source =
        spread.kind === "cover"
          ? sourceDocument.cover.elements.find((entry) => entry.id === element.id)
          : sourceDocument.spreads
              .find((entry) => entry.id === spread.id)
              ?.elements.find((entry) => entry.id === element.id);
      const sourceElement = source as PhotoFrameElement | undefined;
      if (!sourceElement) continue;
      const result = adaptPhotoCrop({
        crop: sourceElement.crop,
        imageWidthPx: asset.widthPx,
        imageHeightPx: asset.heightPx,
        sourceFrameWidthMm: sourceElement.w,
        sourceFrameHeightMm: sourceElement.h,
        targetFrameWidthMm: element.w,
        targetFrameHeightMm: element.h,
        faceBoxes: asset.faceBoxes ?? null,
      });
      element.crop = result.crop;
      if (result.adjusted) cropsAdjusted += 1;
      faceCount += result.faceCount;
      faceSafeCount += result.faceSafeCount;
      const report = byId.get(`${spread.id}:${element.id}`);
      if (report) {
        report.cropAdjusted = result.adjusted;
        report.faceSafe = result.faceCount === 0 ? null : result.faceSafeCount === result.faceCount;
      }
      for (const issue of result.issues) {
        const issueWithPath = makeIssue(
          issue.code,
          issue.severity,
          `${spread.id}.elements.${element.id}.crop`,
          `${element.id}: ${issue.message}`,
          element.id,
          spread.id,
        );
        issues.push(issueWithPath);
        report?.issues.push(issueWithPath);
      }
    }
  }
  return {
    document: next,
    elements: elements.map((entry) => structuredClone(entry)),
    issues,
    faceCount,
    faceSafeCount,
    cropsAdjusted,
  };
}

function qualityOf(issues: AdaptationIssue[], constraintViolations: number): AdaptationQuality {
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  const info = issues.filter((issue) => issue.severity === "info").length;
  const score = Math.max(
    0,
    Math.round(100 - errors * 25 - warnings * 6 - constraintViolations * 8),
  );
  return {
    score,
    label: score >= 90 ? "excellent" : score >= 75 ? "good" : score >= 55 ? "fair" : "poor",
    errors,
    warnings,
    info,
  };
}

function emptyMetrics(
  document: PhotoBookDocument,
  target: Product,
  rules: ProductRules,
): AdaptationMetrics {
  return {
    aspectDelta: round(
      Math.abs(
        Math.log(
          target.trimWidthMm /
            target.trimHeightMm /
            (document.product.trimWidthMm / document.product.trimHeightMm),
        ),
      ),
      4,
    ),
    scaleX: 1,
    scaleY: 1,
    uniformScale: null,
    typographyScale: 1,
    safeMarginMm: target.safeMm,
    marginDeltaMm: round(target.safeMm - document.product.safeMm),
    spineDeltaMm: round(
      productSpineWidth(target, rules) - productSpineWidth(document.product, rules),
    ),
    spreadWideFrames: 0,
    faceCount: 0,
    faceSafeCount: 0,
    cropsAdjusted: 0,
    constraintViolations: 0,
  };
}

function rejectedResult(
  document: PhotoBookDocument,
  target: Product,
  rules: ProductRules,
  issue: AdaptationIssue,
): AdaptDocumentResult {
  const issues = [issue];
  const metrics = emptyMetrics(document, target, rules);
  const report: AdaptationReport = {
    version: 1,
    status: "rejected",
    tier: null,
    deterministic: true,
    source: endpoint(document.product, rules),
    target: endpoint(target, rules),
    selectedLayoutIds: [],
    metrics,
    quality: qualityOf(issues, 0),
    issues,
    elements: [],
  };
  return { document: clone(document), report };
}

/**
 * Deterministically adapt a document to a target product snapshot. Only the
 * geometry/layout is adapted; pagination and binding page model are validated
 * up front and rejected rather than silently dropping pages.
 */
export function adaptDocument(
  documentInput: PhotoBookDocument,
  targetInput: Product,
  options: AdaptDocumentOptions = {},
): AdaptDocumentResult {
  const document = documentSchema.parse(clone(documentInput)) as PhotoBookDocument;
  const rules = options.rules ?? getProductRules();
  const target: Product = clone(targetInput);
  const targetSpine = productSpineWidth(target, rules);
  target.spineWidthMm = targetSpine;
  const sourcePageModel = getBinding(document.product.binding, rules).pageModel;
  const targetPageModel = getBinding(target.binding, rules).pageModel;
  const actualPages = document.spreads.reduce((sum, spread) => sum + spread.pages.length, 0);

  if (sourcePageModel !== targetPageModel) {
    return rejectedResult(
      document,
      target,
      rules,
      makeIssue(
        "binding-page-model-mismatch",
        "error",
        "product.binding",
        `Adaptation from ${document.product.binding} (${sourcePageModel}) to ${target.binding} (${targetPageModel}) needs re-pagination and was not applied.`,
      ),
    );
  }
  if (target.pageCount !== document.product.pageCount || target.pageCount !== actualPages) {
    return rejectedResult(
      document,
      target,
      rules,
      makeIssue(
        "page-count-mismatch",
        "error",
        "product.pageCount",
        `Adaptation preserves pagination: target ${target.pageCount} pages does not match the document's ${actualPages} pages.`,
      ),
    );
  }

  const sourceSafe = document.product.safeMm;
  const targetSafe = target.safeMm;
  const sourceBleed = document.product.bleedMm;
  const targetBleed = target.bleedMm;
  const pages = sourcePageModel === "single" ? 1 : 2;
  const sourceSpreadWidth = document.product.trimWidthMm * pages;
  const targetSpreadWidth = target.trimWidthMm * pages;
  const sourceHeight = document.product.trimHeightMm;
  const targetHeight = target.trimHeightMm;
  const sourceContentW = Math.max(0.01, sourceSpreadWidth - sourceSafe * 2);
  const sourceContentH = Math.max(0.01, sourceHeight - sourceSafe * 2);
  const targetContentW = Math.max(0.01, targetSpreadWidth - targetSafe * 2);
  const targetContentH = Math.max(0.01, targetHeight - targetSafe * 2);
  const scaleX = targetContentW / sourceContentW;
  const scaleY = targetContentH / sourceContentH;
  const uniformScale = Math.min(scaleX, scaleY);
  const typographyScale = Math.sqrt(scaleX * scaleY);
  const tolerance = options.aspectTolerance ?? 0.02;
  const uniformCandidate = Math.abs(scaleX / scaleY - 1) <= tolerance;

  const constraintMap = createConstraintMap(
    sourceSpreadWidth,
    sourceHeight,
    targetSpreadWidth,
    targetHeight,
    sourceSafe,
    targetSafe,
  );
  const uniformMap = uniformCandidate
    ? createUniformMap(
        sourceSpreadWidth,
        sourceHeight,
        targetSpreadWidth,
        targetHeight,
        sourceSafe,
        targetSafe,
        uniformScale,
      )
    : null;
  const context: TierContext = {
    document,
    target,
    rules,
    tier: "constraint",
    preferredLayoutId: options.layoutId,
    sourceSpreadWidth,
    sourceSpreadHeight: sourceHeight,
    targetSpreadWidth,
    targetSpreadHeight: targetHeight,
    sourceSafe,
    targetSafe,
    sourceBleed,
    targetBleed,
    sourceSpine: productSpineWidth(document.product, rules),
    targetSpine,
    uniformMap,
    constraintMap,
    typographyScale,
  };

  let chosenTier: AdaptationTier = "constraint";
  let interior: SpreadAdaptation | null = null;
  let relayoutReason: string | null = null;

  if (uniformCandidate) {
    const trial = adaptInterior(context, "uniform");
    if (trial.failures.length === 0) {
      chosenTier = "uniform";
      interior = trial;
    }
  }
  if (!interior) {
    const trial = adaptInterior(context, "constraint");
    if (trial.failures.length === 0) {
      chosenTier = "constraint";
      interior = trial;
    } else if (trial.failures.every((failure) => failure.canRelayout)) {
      const layoutTrial = adaptInterior(context, "relayout");
      if (!layoutTrial.missingRelayout && layoutTrial.failures.length === 0) {
        chosenTier = "relayout";
        interior = layoutTrial;
        relayoutReason = `${trial.failures.length} element constraint(s) required a library layout.`;
      } else {
        chosenTier = "constraint";
        interior = trial;
      }
    } else {
      chosenTier = "constraint";
      interior = trial;
    }
  }

  const coverResult = adaptCover(document, target, rules, targetSpine);
  const nextDocument: PhotoBookDocument = {
    ...clone(document),
    schemaVersion: CURRENT_DOCUMENT_VERSION,
    product: target,
    cover: coverResult.cover,
    spreads: interior.spreads,
  };
  const beforeDocument = document;
  // Persist the adapted spread objects; finalizePhotos clones the full doc.
  const finalized = finalizePhotos(nextDocument, document, [
    ...interior.elements,
    ...coverResult.elements,
  ]);
  const adaptedDocument = documentSchema.parse(finalized.document) as PhotoBookDocument;
  void beforeDocument;

  const allIssues: AdaptationIssue[] = [
    ...interior.issues,
    ...coverResult.issues,
    ...finalized.issues,
    ...finalized.elements.flatMap((element) => element.issues),
  ];
  if (chosenTier === "relayout" && relayoutReason) {
    allIssues.unshift(
      makeIssue("relayout-applied", "info", "spreads", `Re-layout applied: ${relayoutReason}`),
    );
  }
  const uniqueIssues = [...allIssues].sort((left, right) => {
    return (
      left.path.localeCompare(right.path) ||
      left.code.localeCompare(right.code) ||
      left.message.localeCompare(right.message)
    );
  });
  const constraintViolations = finalized.elements.filter(
    (element) => !element.constraintsSatisfied,
  ).length;
  const failedSpreads = new Set(interior.failures.map((failure) => failure.spreadId));
  const metrics: AdaptationMetrics = {
    aspectDelta: round(
      Math.abs(
        Math.log(
          target.trimWidthMm /
            target.trimHeightMm /
            (document.product.trimWidthMm / document.product.trimHeightMm),
        ),
      ),
      4,
    ),
    scaleX: round(scaleX, 4),
    scaleY: round(scaleY, 4),
    uniformScale: chosenTier === "uniform" ? round(uniformScale, 4) : null,
    typographyScale: round(typographyScale, 4),
    safeMarginMm: target.safeMm,
    marginDeltaMm: round(target.safeMm - document.product.safeMm),
    spineDeltaMm: coverResult.spineDeltaMm,
    spreadWideFrames: interior.spreadWideFrames,
    faceCount: finalized.faceCount,
    faceSafeCount: finalized.faceSafeCount,
    cropsAdjusted: finalized.cropsAdjusted,
    constraintViolations,
  };
  void failedSpreads;
  const report: AdaptationReport = {
    version: 1,
    status: "adapted",
    tier: chosenTier,
    deterministic: true,
    source: endpoint(document.product, rules),
    target: endpoint(target, rules),
    selectedLayoutIds: [...new Set(interior.selectedLayoutIds)],
    metrics,
    quality: qualityOf(uniqueIssues, constraintViolations),
    issues: uniqueIssues,
    elements: finalized.elements,
  };
  return { document: adaptedDocument, report };
}

/** Convenience wrapper for a product config selected in the configurator. */
export function adaptDocumentToConfig(
  document: PhotoBookDocument,
  config: ProductConfig,
  options: AdaptDocumentOptions = {},
): AdaptDocumentResult {
  const rules = options.rules ?? getProductRules();
  const target = productFromConfig(config, document.product.paper, rules);
  return adaptDocument(document, target, { ...options, rules });
}
