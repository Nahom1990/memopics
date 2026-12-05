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
  { id: "free", label: "Free", ratio: null },
] as const;

export type CropAspectPreset = (typeof cropAspectPresets)[number]["id"];

export const defaultCrop: Crop = {
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  zoom: 1,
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
    straighten: clamp(merged.straighten, STRAIGHTEN_MIN, STRAIGHTEN_MAX),
    flipX: Boolean(merged.flipX),
    flipY: Boolean(merged.flipY),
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
  if (!entry || entry.ratio === null) return clampCrop({ ...crop, zoom: 1 });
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
