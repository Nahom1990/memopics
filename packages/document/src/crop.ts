import { effectiveDpi, type DpiStatus } from "@photobook/projects";

import type { Crop, FaceBox } from "./types";

export const CROP_ZOOM_MIN = 1;
export const CROP_ZOOM_MAX = 8;
export const STRAIGHTEN_MIN = -15;
export const STRAIGHTEN_MAX = 15;

export const cropAspectPresets = [
  { id: "original", label: "Original", ratio: null },
  { id: "square", label: "1:1", ratio: 1 },
  { id: "portrait-4-5", label: "4:5", ratio: 4 / 5 },
  { id: "classic-3-2", label: "3:2", ratio: 3 / 2 },
  { id: "wide-16-9", label: "16:9", ratio: 16 / 9 },
] as const;

export type CropAspectPreset = (typeof cropAspectPresets)[number]["id"];

export const defaultCrop: Crop = {
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  zoom: 1,
  panX: 0.5,
  panY: 0.5,
  straighten: 0,
  flipX: false,
  flipY: false,
};

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}

export function clampCrop(input: Partial<Crop> = {}): Crop {
  const merged = { ...defaultCrop, ...input };
  const w = clamp(merged.w, 0.01, 1);
  const h = clamp(merged.h, 0.01, 1);
  return {
    w,
    h,
    x: clamp(merged.x, 0, Math.max(0, 1 - w)),
    y: clamp(merged.y, 0, Math.max(0, 1 - h)),
    zoom: clamp(merged.zoom, CROP_ZOOM_MIN, CROP_ZOOM_MAX),
    panX: clamp(merged.panX, 0, 1),
    panY: clamp(merged.panY, 0, 1),
    straighten: clamp(merged.straighten, STRAIGHTEN_MIN, STRAIGHTEN_MAX),
    flipX: Boolean(merged.flipX),
    flipY: Boolean(merged.flipY),
  };
}

export interface FrameImageGeometry {
  /** Scaled full image dimensions, in frame units. */
  imageWidth: number;
  imageHeight: number;
  /** Image origin relative to the visible crop centre. */
  imageX: number;
  imageY: number;
  /** Size of the selected source crop after cover-fitting and straighten. */
  sourceWidth: number;
  sourceHeight: number;
  frameWidth: number;
  frameHeight: number;
  /** Offset of the crop centre from the frame centre, in frame units. */
  offsetX: number;
  offsetY: number;
  minOffsetX: number;
  maxOffsetX: number;
  minOffsetY: number;
  maxOffsetY: number;
  /** Distance the image can travel in each axis. Zero means locked. */
  travelX: number;
  travelY: number;
  panX: number;
  panY: number;
  angleRadians: number;
}

interface AxisInterval {
  min: number;
  max: number;
}

const FRAME_GEOMETRY_EPSILON = 0.000001;

function intersectAxis(interval: AxisInterval, min: number, max: number): AxisInterval {
  if (min > max) [min, max] = [max, min];
  return {
    min: Math.max(interval.min, min),
    max: Math.min(interval.max, max),
  };
}

function emptyAxis(): AxisInterval {
  return { min: 0, max: 0 };
}

/**
 * Horizontal travel that keeps all four frame corners inside the rotated source
 * crop. `offsetY` is held at the current vertical position so the two controls
 * always describe a reachable path.
 */
function horizontalBounds(
  sourceWidth: number,
  sourceHeight: number,
  frameWidth: number,
  frameHeight: number,
  cos: number,
  sin: number,
  offsetY: number,
): AxisInterval {
  let interval: AxisInterval = { min: -Infinity, max: Infinity };
  const hw = frameWidth / 2;
  const hh = frameHeight / 2;
  for (const [px, py] of [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ] as const) {
    const qxBase = cos * px + sin * (py - offsetY);
    if (Math.abs(cos) > FRAME_GEOMETRY_EPSILON) {
      interval = intersectAxis(
        interval,
        (qxBase - sourceWidth / 2) / cos,
        (qxBase + sourceWidth / 2) / cos,
      );
    } else if (Math.abs(qxBase) > sourceWidth / 2 + FRAME_GEOMETRY_EPSILON) {
      return emptyAxis();
    }
    const qyBase = -sin * px + cos * (py - offsetY);
    if (Math.abs(sin) > FRAME_GEOMETRY_EPSILON) {
      interval = intersectAxis(
        interval,
        (-sourceHeight / 2 - qyBase) / sin,
        (sourceHeight / 2 - qyBase) / sin,
      );
    } else if (Math.abs(qyBase) > sourceHeight / 2 + FRAME_GEOMETRY_EPSILON) {
      return emptyAxis();
    }
  }
  if (!Number.isFinite(interval.min) || !Number.isFinite(interval.max)) return emptyAxis();
  return interval;
}

/** Vertical travel that keeps all four frame corners inside the source crop. */
function verticalBounds(
  sourceWidth: number,
  sourceHeight: number,
  frameWidth: number,
  frameHeight: number,
  cos: number,
  sin: number,
  offsetX: number,
): AxisInterval {
  let interval: AxisInterval = { min: -Infinity, max: Infinity };
  const hw = frameWidth / 2;
  const hh = frameHeight / 2;
  for (const [px, py] of [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ] as const) {
    const qxBase = -cos * offsetX + cos * px + sin * py;
    if (Math.abs(sin) > FRAME_GEOMETRY_EPSILON) {
      interval = intersectAxis(
        interval,
        (qxBase - sourceWidth / 2) / sin,
        (qxBase + sourceWidth / 2) / sin,
      );
    } else if (Math.abs(qxBase) > sourceWidth / 2 + FRAME_GEOMETRY_EPSILON) {
      return emptyAxis();
    }
    const qyBase = -sin * px + sin * offsetX + cos * py;
    if (Math.abs(cos) > FRAME_GEOMETRY_EPSILON) {
      interval = intersectAxis(
        interval,
        (qyBase - sourceHeight / 2) / cos,
        (qyBase + sourceHeight / 2) / cos,
      );
    } else if (Math.abs(qyBase) > sourceHeight / 2 + FRAME_GEOMETRY_EPSILON) {
      return emptyAxis();
    }
  }
  if (!Number.isFinite(interval.min) || !Number.isFinite(interval.max)) return emptyAxis();
  return interval;
}

function normalisedOffset(value: number, travel: number): number {
  return travel > FRAME_GEOMETRY_EPSILON ? clamp(value, 0, 1) : 0.5;
}

/** True when every frame corner stays inside the rotated source crop. */
function offsetsCoverFrame(
  sourceWidth: number,
  sourceHeight: number,
  frameWidth: number,
  frameHeight: number,
  cos: number,
  sin: number,
  offsetX: number,
  offsetY: number,
): boolean {
  const hw = frameWidth / 2;
  const hh = frameHeight / 2;
  for (const [px, py] of [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ] as const) {
    const dx = px - offsetX;
    const dy = py - offsetY;
    const qx = cos * dx + sin * dy;
    const qy = -sin * dx + cos * dy;
    if (
      Math.abs(qx) > sourceWidth / 2 + FRAME_GEOMETRY_EPSILON ||
      Math.abs(qy) > sourceHeight / 2 + FRAME_GEOMETRY_EPSILON
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Shared photo geometry for the canvas, preview and future print renderer.
 *
 * The source crop is expressed by `crop.x/y/w/h`; `panX/panY` only move the
 * already-cropped image inside the frame. Both are fractions, so the result is
 * independent of screen pixels or print DPI. Straighten scales the image up
 * enough that the frame corners stay covered, and the returned travel bounds
 * are solved against all four frame corners after rotation.
 */
export function frameImageGeometry(input: {
  imageWidthPx: number;
  imageHeightPx: number;
  frameWidth: number;
  frameHeight: number;
  crop: Crop;
}): FrameImageGeometry {
  const frameWidth = Math.max(0.1, input.frameWidth);
  const frameHeight = Math.max(0.1, input.frameHeight);
  const imageWidthPx = Math.max(1, input.imageWidthPx);
  const imageHeightPx = Math.max(1, input.imageHeightPx);
  const crop = clampCrop(input.crop);
  const coverScale = Math.max(
    frameWidth / (imageWidthPx * crop.w),
    frameHeight / (imageHeightPx * crop.h),
  );
  const radians = (crop.straighten * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  // The whole selected crop is drawn larger by the zoom; the frame looks
  // through its centre. Travel is the extra crop area outside the frame.
  let sourceWidth = imageWidthPx * crop.w * coverScale * crop.zoom;
  let sourceHeight = imageHeightPx * crop.h * coverScale * crop.zoom;
  const requiredWidth = frameWidth * Math.abs(cos) + frameHeight * Math.abs(sin);
  const requiredHeight = frameWidth * Math.abs(sin) + frameHeight * Math.abs(cos);
  const extra = Math.max(
    1,
    requiredWidth / Math.max(0.001, sourceWidth),
    requiredHeight / Math.max(0.001, sourceHeight),
  );
  sourceWidth *= extra;
  sourceHeight *= extra;
  const scale = coverScale * crop.zoom * extra;
  const imageWidth = imageWidthPx * scale;
  const imageHeight = imageHeightPx * scale;
  const sourceCenterX = (crop.x + crop.w / 2) * imageWidth;
  const sourceCenterY = (crop.y + crop.h / 2) * imageHeight;
  let xBounds = horizontalBounds(sourceWidth, sourceHeight, frameWidth, frameHeight, cos, sin, 0);
  let yBounds = verticalBounds(sourceWidth, sourceHeight, frameWidth, frameHeight, cos, sin, 0);
  // The intersection of the rotated frame with the crop is a convex polygon.
  // The axis bounds above ignore the live opposite-axis offset, so a diagonal
  // drag could uncover a corner. Shrink the rectangle until all four corners
  // are safe; convexity then guarantees the whole rectangle is safe.
  for (let step = 0; step < 24; step += 1) {
    const corners = [
      [xBounds.min, yBounds.min],
      [xBounds.min, yBounds.max],
      [xBounds.max, yBounds.min],
      [xBounds.max, yBounds.max],
    ] as const;
    if (
      corners.every(([offsetX, offsetY]) =>
        offsetsCoverFrame(
          sourceWidth,
          sourceHeight,
          frameWidth,
          frameHeight,
          cos,
          sin,
          offsetX,
          offsetY,
        ),
      )
    ) {
      break;
    }
    xBounds = { min: xBounds.min * 0.82, max: xBounds.max * 0.82 };
    yBounds = { min: yBounds.min * 0.82, max: yBounds.max * 0.82 };
  }
  const travelX = Math.max(0, xBounds.max - xBounds.min);
  const travelY = Math.max(0, yBounds.max - yBounds.min);
  const panX = normalisedOffset(crop.panX, travelX);
  const panY = normalisedOffset(crop.panY, travelY);
  return {
    imageWidth,
    imageHeight,
    imageX: -sourceCenterX,
    imageY: -sourceCenterY,
    sourceWidth,
    sourceHeight,
    frameWidth,
    frameHeight,
    offsetX: travelX > FRAME_GEOMETRY_EPSILON ? xBounds.min + panX * travelX : 0,
    offsetY: travelY > FRAME_GEOMETRY_EPSILON ? yBounds.min + panY * travelY : 0,
    minOffsetX: xBounds.min,
    maxOffsetX: xBounds.max,
    minOffsetY: yBounds.min,
    maxOffsetY: yBounds.max,
    travelX,
    travelY,
    panX,
    panY,
    angleRadians: radians,
  };
}

export function cropAspect(crop: Crop, imageWidthPx: number, imageHeightPx: number): number {
  const imageAspect = imageWidthPx > 0 && imageHeightPx > 0 ? imageWidthPx / imageHeightPx : 1;
  return (crop.w * imageAspect) / Math.max(0.0001, crop.h);
}

/**
 * Fit the largest crop with the requested aspect inside the image. The crop
 * rectangle is expressed in normalised image coordinates.
 */
export function applyCropAspect(
  crop: Crop,
  preset: CropAspectPreset,
  imageWidthPx: number,
  imageHeightPx: number,
): Crop {
  const entry = cropAspectPresets.find((value) => value.id === preset);
  if (!entry) return crop;
  if (entry.id === "original") {
    return clampCrop({
      ...crop,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      zoom: 1,
      panX: 0.5,
      panY: 0.5,
    });
  }
  if (entry.ratio === null) return clampCrop({ ...crop, zoom: 1 });
  const imageAspect = imageWidthPx > 0 && imageHeightPx > 0 ? imageWidthPx / imageHeightPx : 1;
  const ratio = entry.ratio;
  let w = 1;
  let h = 1;
  if (ratio >= imageAspect) {
    h = imageAspect / ratio;
  } else {
    w = ratio / imageAspect;
  }
  const centerX = crop.x + crop.w / 2;
  const centerY = crop.y + crop.h / 2;
  return clampCrop({
    ...crop,
    w,
    h,
    x: centerX - w / 2,
    y: centerY - h / 2,
    zoom: 1,
  });
}

export function setCropZoom(crop: Crop, zoom: number): Crop {
  return clampCrop({ ...crop, zoom });
}

export function setCropStraighten(crop: Crop, degrees: number): Crop {
  return clampCrop({ ...crop, straighten: degrees });
}

export function flipCrop(crop: Crop, axis: "x" | "y"): Crop {
  return clampCrop({
    ...crop,
    flipX: axis === "x" ? !crop.flipX : crop.flipX,
    flipY: axis === "y" ? !crop.flipY : crop.flipY,
  });
}

export function resetCrop(): Crop {
  return { ...defaultCrop };
}

/**
 * The currently visible part of the source image after zoom. Zoom shrinks the
 * visible window around the crop centre, so the frame can never go empty.
 */
export function visibleCropWindow(cropInput: Crop): Crop {
  const crop = clampCrop(cropInput);
  const w = crop.w / crop.zoom;
  const h = crop.h / crop.zoom;
  return clampCrop({
    ...crop,
    w,
    h,
    x: crop.x + (crop.w - w) / 2,
    y: crop.y + (crop.h - h) / 2,
  });
}

export interface FaceCropStatus {
  containsFace: boolean;
  cutsFace: boolean;
  /** Faces that are partially visible or cut by the crop boundary. */
  cutFaces: FaceBox[];
}

export function faceCropStatus(crop: Crop, faces: FaceBox[] | null | undefined): FaceCropStatus {
  if (!faces || faces.length === 0) {
    return { containsFace: false, cutsFace: false, cutFaces: [] };
  }
  const window = visibleCropWindow(crop);
  const epsilon = 0.0001;
  const contains = (face: FaceBox) =>
    face.x >= window.x - epsilon &&
    face.y >= window.y - epsilon &&
    face.x + face.w <= window.x + window.w + epsilon &&
    face.y + face.h <= window.y + window.h + epsilon;
  const intersects = (face: FaceBox) =>
    face.x < window.x + window.w &&
    face.x + face.w > window.x &&
    face.y < window.y + window.h &&
    face.y + face.h > window.y;
  const contained = faces.filter(contains);
  const cutFaces = faces.filter((face) => intersects(face) && !contains(face));
  return { containsFace: contained.length > 0, cutsFace: cutFaces.length > 0, cutFaces };
}

/**
 * Expand and shift the crop just enough to include a face. Used by the
 * "Fix crop" action. It preserves the crop centre where possible.
 */
export function fixCropForFace(cropInput: Crop, face: FaceBox): Crop {
  const crop = clampCrop(cropInput);
  const left = Math.min(crop.x, Math.max(0, face.x - 0.01));
  const top = Math.min(crop.y, Math.max(0, face.y - 0.01));
  const right = Math.max(crop.x + crop.w, Math.min(1, face.x + face.w + 0.01));
  const bottom = Math.max(crop.y + crop.h, Math.min(1, face.y + face.h + 0.01));
  return clampCrop({
    ...crop,
    x: left,
    y: top,
    w: Math.max(0.05, right - left),
    h: Math.max(0.05, bottom - top),
    zoom: 1,
  });
}

export interface FrameDpiResult {
  dpi: number;
  status: DpiStatus;
  /** Green ≥ 200, amber 150–199, red < 150 by default. */
  badge: "green" | "amber" | "red";
  printedWidthMm: number;
  printedHeightMm: number;
}

/**
 * Effective DPI for a photo frame. The visible source pixels are reduced by
 * crop zoom and by cover-fitting the image into the frame.
 */
export function frameDpi(input: {
  widthPx: number;
  heightPx: number;
  frameWidthMm: number;
  frameHeightMm: number;
  crop: Crop;
  good?: number;
  caution?: number;
}): FrameDpiResult {
  const frameWidthMm = Math.max(0.1, input.frameWidthMm);
  const frameHeightMm = Math.max(0.1, input.frameHeightMm);
  const crop = clampCrop(input.crop);
  const frameAspect = frameWidthMm / frameHeightMm;
  const imageAspect = input.widthPx / Math.max(1, input.heightPx);
  let visibleWidthPx = input.widthPx;
  let visibleHeightPx = input.heightPx;
  if (imageAspect > frameAspect) {
    visibleWidthPx = input.heightPx * frameAspect;
  } else {
    visibleHeightPx = input.widthPx / frameAspect;
  }
  visibleWidthPx *= crop.w;
  visibleHeightPx *= crop.h;
  visibleWidthPx /= crop.zoom;
  visibleHeightPx /= crop.zoom;
  const horizontal = effectiveDpi(visibleWidthPx, frameWidthMm);
  const vertical = effectiveDpi(visibleHeightPx, frameHeightMm);
  const dpi = Math.floor(Math.min(horizontal, vertical));
  const good = input.good ?? 200;
  const caution = input.caution ?? 150;
  const status: DpiStatus = dpi >= good ? "good" : dpi >= caution ? "caution" : "low";
  return {
    dpi,
    status,
    badge: status === "good" ? "green" : status === "caution" ? "amber" : "red",
    printedWidthMm: frameWidthMm,
    printedHeightMm: frameHeightMm,
  };
}
