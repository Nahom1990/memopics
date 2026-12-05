import { describe, expect, it } from "vitest";

import {
  CROP_ZOOM_MAX,
  CROP_ZOOM_MIN,
  applyCropAspect,
  clampCrop,
  cropAspectPresets,
  cropAspect,
  defaultCrop,
  faceCropStatus,
  fixCropForFace,
  flipCrop,
  frameDpi,
  resetCrop,
  setCropStraighten,
  setCropZoom,
  visibleCropWindow,
} from "./crop";

const image = { width: 3000, height: 2000 };

describe("crop math", () => {
  it("clamps translations and zoom so the frame never goes empty", () => {
    const crop = clampCrop({ x: 2, y: -4, w: 0.5, h: 0.4, zoom: 0.1, straighten: -99 });
    expect(crop.x).toBe(0.5);
    expect(crop.y).toBe(0);
    expect(crop.zoom).toBe(CROP_ZOOM_MIN);
    expect(crop.straighten).toBe(-15);
    expect(visibleCropWindow(crop).w).toBeCloseTo(0.5);
  });

  it("applies every aspect preset with the requested visible pixel ratio", () => {
    for (const preset of cropAspectPresets) {
      if (preset.ratio === null) continue;
      const crop = applyCropAspect(defaultCrop, preset.id, image.width, image.height);
      expect(crop.zoom).toBe(1);
      expect(crop.x).toBeGreaterThanOrEqual(0);
      expect(crop.y).toBeGreaterThanOrEqual(0);
      expect(crop.x + crop.w).toBeLessThanOrEqual(1.0001);
      expect(crop.y + crop.h).toBeLessThanOrEqual(1.0001);
      expect(cropAspect(crop, image.width, image.height)).toBeCloseTo(preset.ratio, 4);
    }
  });

  it("keeps a centred crop centre when changing aspect", () => {
    const start = clampCrop({ x: 0.2, y: 0.2, w: 0.6, h: 0.6 });
    const next = applyCropAspect(start, "square", image.width, image.height);
    expect(next.x + next.w / 2).toBeCloseTo(0.5, 3);
    expect(next.y + next.h / 2).toBeCloseTo(0.5, 3);
  });

  it("limits zoom and straightening", () => {
    expect(setCropZoom(defaultCrop, 99).zoom).toBe(CROP_ZOOM_MAX);
    expect(setCropZoom(defaultCrop, 0).zoom).toBe(CROP_ZOOM_MIN);
    expect(setCropStraighten(defaultCrop, 40).straighten).toBe(15);
    expect(setCropStraighten(defaultCrop, -40).straighten).toBe(-15);
  });

  it("toggles flips and resets", () => {
    const flipped = flipCrop(flipCrop(defaultCrop, "x"), "x");
    expect(flipped.flipX).toBe(false);
    expect(flipCrop(defaultCrop, "y").flipY).toBe(true);
    expect(resetCrop()).toEqual(defaultCrop);
  });

  it("degrades gracefully when face boxes are null", () => {
    expect(faceCropStatus(defaultCrop, null)).toEqual({
      containsFace: false,
      cutsFace: false,
      cutFaces: [],
    });
    expect(faceCropStatus(defaultCrop, undefined).cutsFace).toBe(false);
  });

  it("detects and fixes a face cut by the crop", () => {
    const face = { x: 0.4, y: 0.1, w: 0.2, h: 0.2 };
    const crop = clampCrop({ x: 0, y: 0, w: 0.5, h: 0.5 });
    const status = faceCropStatus(crop, [face]);
    expect(status.cutsFace).toBe(true);
    expect(status.cutFaces).toHaveLength(1);
    const fixed = fixCropForFace(crop, face);
    expect(faceCropStatus(fixed, [face]).cutsFace).toBe(false);
  });
});

describe("DPI classification", () => {
  it("classifies green at 200 DPI and above", () => {
    const result = frameDpi({
      widthPx: 3000,
      heightPx: 2000,
      frameWidthMm: 100,
      frameHeightMm: 80,
      crop: defaultCrop,
    });
    expect(result.dpi).toBeGreaterThanOrEqual(200);
    expect(result.status).toBe("good");
    expect(result.badge).toBe("green");
  });

  it("classifies amber between 150 and 199 DPI", () => {
    const result = frameDpi({
      widthPx: 620,
      heightPx: 500,
      frameWidthMm: 100,
      frameHeightMm: 80,
      crop: defaultCrop,
    });
    expect(result.dpi).toBeGreaterThanOrEqual(150);
    expect(result.dpi).toBeLessThan(200);
    expect(result.status).toBe("caution");
    expect(result.badge).toBe("amber");
  });

  it("classifies red below 150 DPI", () => {
    const result = frameDpi({
      widthPx: 320,
      heightPx: 260,
      frameWidthMm: 100,
      frameHeightMm: 80,
      crop: defaultCrop,
    });
    expect(result.dpi).toBeLessThan(150);
    expect(result.status).toBe("low");
    expect(result.badge).toBe("red");
  });

  it("reduces effective DPI as the crop zooms in", () => {
    const zoomed = frameDpi({
      widthPx: 3000,
      heightPx: 2000,
      frameWidthMm: 100,
      frameHeightMm: 80,
      crop: clampCrop({ zoom: 4 }),
    });
    const unzoomed = frameDpi({
      widthPx: 3000,
      heightPx: 2000,
      frameWidthMm: 100,
      frameHeightMm: 80,
      crop: defaultCrop,
    });
    expect(zoomed.dpi).toBeLessThan(unzoomed.dpi);
  });
});
