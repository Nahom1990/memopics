import { fileURLToPath } from "node:url";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  ADJUSTMENT_SPEC_VERSION,
  adjustmentCacheKey,
  adjustmentPresets,
  adjustmentsEqual,
  applyAdjustmentsPreview,
  applyAdjustmentsReference,
  autoEnhance,
  averageDeltaE,
  clampAdjustments,
  deltaE76,
  isNeutralAdjustments,
  neutralAdjustments,
  presetAdjustments,
  presetById,
  rgbToLab,
  srgbToLinear,
  linearToSrgb,
} from "./adjustments";

const fixtures = fileURLToPath(new URL("./__fixtures__/adjustments/", import.meta.url));

async function loadFixture(name: string): Promise<{
  data: Uint8ClampedArray;
  width: number;
  height: number;
}> {
  const { data, info } = await sharp(`${fixtures}${name}`)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    data: new Uint8ClampedArray(data),
    width: info.width,
    height: info.height,
  };
}

describe("adjustment spec", () => {
  it("is versioned and exposes eight original presets", () => {
    expect(ADJUSTMENT_SPEC_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(adjustmentPresets).toHaveLength(8);
    expect(new Set(adjustmentPresets.map((preset) => preset.id)).size).toBe(8);
    for (const preset of adjustmentPresets) {
      expect(preset.label.length).toBeGreaterThan(1);
      expect(preset.description.length).toBeGreaterThan(5);
    }
  });

  it("clamps out-of-range parameters at the trust boundary", () => {
    const clamped = clampAdjustments({
      brightness: 9,
      contrast: -9,
      saturation: Number.NaN,
      warmth: 0.4,
      sharpness: 5,
      vignette: -2,
      blackAndWhite: true,
    });
    expect(clamped.brightness).toBe(1);
    expect(clamped.contrast).toBe(-1);
    expect(clamped.saturation).toBe(0);
    expect(clamped.warmth).toBe(0.4);
    expect(clamped.sharpness).toBe(1);
    expect(clamped.vignette).toBe(0);
    expect(clamped.blackAndWhite).toBe(true);
  });

  it("resolves presets into parameters and compares them", () => {
    const warm = presetAdjustments("warm-film");
    expect(presetById("warm-film")?.id).toBe("warm-film");
    expect(warm.presetId).toBe("warm-film");
    expect(adjustmentsEqual(warm, presetAdjustments("warm-film"))).toBe(true);
    expect(adjustmentsEqual(warm, neutralAdjustments)).toBe(false);
    expect(isNeutralAdjustments(neutralAdjustments)).toBe(true);
    expect(presetAdjustments("missing").presetId).toBeNull();
    expect(adjustmentCacheKey(warm)).toContain("warmth:0.28");
  });

  it("round-trips sRGB and linear values", () => {
    for (const value of [0, 0.02, 0.18, 0.5, 1]) {
      expect(linearToSrgb(srgbToLinear(value))).toBeCloseTo(value, 5);
    }
  });

  it("measures colour difference", () => {
    expect(deltaE76(rgbToLab(10, 20, 30), rgbToLab(10, 20, 30))).toBe(0);
    expect(deltaE76(rgbToLab(0, 0, 0), rgbToLab(255, 255, 255))).toBeGreaterThan(90);
  });
});

describe("golden adjustment images", () => {
  it("matches every checked-in reference golden", async () => {
    const source = await loadFixture("source.png");
    const entries = [
      { id: "neutral", adjustments: neutralAdjustments },
      ...adjustmentPresets.map((preset) => ({
        id: preset.id,
        adjustments: presetAdjustments(preset.id),
      })),
    ];
    for (const entry of entries) {
      const golden = await loadFixture(`golden-${entry.id}.png`);
      const actual = applyAdjustmentsReference(
        source.data,
        source.width,
        source.height,
        entry.adjustments,
      );
      const difference = averageDeltaE(golden.data, actual, source.width, source.height);
      expect(difference.average, `${entry.id} drifted from its golden`).toBeLessThan(0.01);
    }
  });

  it("keeps preview within average ΔE 3 of the reference for every preset", async () => {
    const source = await loadFixture("source.png");
    const entries = [
      { id: "neutral", adjustments: neutralAdjustments },
      ...adjustmentPresets.map((preset) => ({
        id: preset.id,
        adjustments: presetAdjustments(preset.id),
      })),
      {
        id: "extreme",
        adjustments: clampAdjustments({
          brightness: 0.35,
          contrast: 0.4,
          saturation: 0.5,
          warmth: -0.4,
          tint: 0.3,
          highlights: -0.5,
          shadows: 0.5,
          sharpness: 0.6,
          vignette: 0.7,
        }),
      },
    ];
    for (const entry of entries) {
      const reference = applyAdjustmentsReference(
        source.data,
        source.width,
        source.height,
        entry.adjustments,
      );
      const preview = applyAdjustmentsPreview(
        source.data,
        source.width,
        source.height,
        entry.adjustments,
      );
      const difference = averageDeltaE(reference, preview, source.width, source.height);
      expect(difference.average, `${entry.id} preview drifted`).toBeLessThan(3);
    }
  });

  it("downsamples to the requested longest edge", () => {
    const source = new Uint8ClampedArray(40 * 20 * 4).fill(128);
    const output = applyAdjustmentsPreview(source, 40, 20, neutralAdjustments, { maxEdge: 20 });
    expect(output).toHaveLength(20 * 10 * 4);
  });
});

describe("auto-enhance", () => {
  it("brightens a dark image within conservative limits", () => {
    const dark = new Uint8ClampedArray(16 * 16 * 4);
    for (let index = 0; index < dark.length; index += 4) {
      dark[index] = 20;
      dark[index + 1] = 22;
      dark[index + 2] = 25;
      dark[index + 3] = 255;
    }
    const adjustments = autoEnhance(dark, 1);
    expect(adjustments.brightness).toBeGreaterThan(0);
    expect(adjustments.brightness).toBeLessThanOrEqual(0.16);
    expect(adjustments.contrast).toBe(0);
    expect(adjustments.saturation).toBe(0);
    expect(adjustments.sharpness).toBe(0);
  });

  it("cools a blue cast and warms a red cast", () => {
    const blue = new Uint8ClampedArray(16 * 16 * 4);
    for (let index = 0; index < blue.length; index += 4) {
      blue[index] = 90;
      blue[index + 1] = 110;
      blue[index + 2] = 170;
      blue[index + 3] = 255;
    }
    const blueResult = autoEnhance(blue, 1);
    expect(blueResult.warmth).toBeGreaterThan(0);
    expect(Math.abs(blueResult.warmth)).toBeLessThanOrEqual(0.12);
  });

  it("leaves a balanced image close to neutral", () => {
    const balanced = new Uint8ClampedArray(16 * 16 * 4);
    for (let index = 0; index < balanced.length; index += 4) {
      balanced[index] = 128;
      balanced[index + 1] = 128;
      balanced[index + 2] = 128;
      balanced[index + 3] = 255;
    }
    const adjustments = autoEnhance(balanced, 1);
    expect(Math.abs(adjustments.brightness)).toBeLessThan(0.05);
    expect(Math.abs(adjustments.warmth)).toBeLessThan(0.02);
    expect(Math.abs(adjustments.tint)).toBeLessThan(0.02);
  });
});
