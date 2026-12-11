import type { PhotoAdjustments } from "./types";

/**
 * Non-destructive photo adjustment reference implementation.
 *
 * The versioned specification lives in `docs/adjustments-spec.md`. This module
 * is the executable reference that the Phase 7 libvips renderer must match.
 * The browser preview uses `applyAdjustmentsPreview`, an independent LUT-based
 * implementation of the same specification, so golden tests can compare the
 * two pipelines.
 */
export const ADJUSTMENT_SPEC_VERSION = "1.0.0";

export const adjustmentKeys = [
  "brightness",
  "contrast",
  "saturation",
  "warmth",
  "tint",
  "highlights",
  "shadows",
  "sharpness",
  "vignette",
  "blackAndWhite",
] as const;

export const neutralAdjustments: PhotoAdjustments = {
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
  presetId: null,
};

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min > 0 ? min : 0;
}

/** Range-clamp adjustment parameters at every trust boundary. */
export function clampAdjustments(input: Partial<PhotoAdjustments> = {}): PhotoAdjustments {
  const merged = { ...neutralAdjustments, ...input };
  return {
    brightness: clamp(merged.brightness, -1, 1),
    contrast: clamp(merged.contrast, -1, 1),
    saturation: clamp(merged.saturation, -1, 1),
    warmth: clamp(merged.warmth, -1, 1),
    tint: clamp(merged.tint, -1, 1),
    highlights: clamp(merged.highlights, -1, 1),
    shadows: clamp(merged.shadows, -1, 1),
    sharpness: clamp(merged.sharpness, 0, 1),
    vignette: clamp(merged.vignette, 0, 1),
    blackAndWhite: Boolean(merged.blackAndWhite),
    presetId: merged.presetId ?? null,
  };
}

export interface AdjustmentPreset {
  id: string;
  label: string;
  description: string;
  adjustments: Omit<PhotoAdjustments, "presetId">;
}

const preset = (
  id: string,
  label: string,
  description: string,
  adjustments: Partial<Omit<PhotoAdjustments, "presetId">>,
): AdjustmentPreset => {
  const { presetId: _presetId, ...neutral } = neutralAdjustments;
  return {
    id,
    label,
    description,
    adjustments: { ...neutral, ...adjustments },
  };
};

/** Eight original looks. Parameters are the source of truth, not the id. */
export const adjustmentPresets: AdjustmentPreset[] = [
  preset("natural", "Natural", "True to the original photograph.", {}),
  preset("warm-film", "Warm film", "Golden highlights and soft warmth.", {
    brightness: 0.03,
    contrast: 0.08,
    saturation: 0.08,
    warmth: 0.28,
    highlights: -0.08,
    shadows: 0.06,
    vignette: 0.12,
  }),
  preset("soft-matte", "Soft matte", "Lifted shadows and a quieter palette.", {
    contrast: -0.14,
    saturation: -0.08,
    highlights: -0.18,
    shadows: 0.2,
    warmth: 0.05,
  }),
  preset("clean-bright", "Clean bright", "Airy light with crisp contrast.", {
    brightness: 0.12,
    contrast: 0.06,
    saturation: 0.04,
    highlights: -0.05,
    shadows: 0.1,
  }),
  preset("mono", "Mono", "Neutral black and white with a gentle vignette.", {
    brightness: 0.02,
    contrast: 0.16,
    blackAndWhite: true,
    vignette: 0.16,
  }),
  preset("faded", "Faded", "Nostalgic contrast with muted colour.", {
    contrast: -0.16,
    saturation: -0.2,
    highlights: 0.08,
    shadows: 0.22,
    vignette: 0.04,
  }),
  preset("vivid", "Vivid", "Punchy colour for celebrations.", {
    contrast: 0.14,
    saturation: 0.28,
    warmth: 0.02,
  }),
  preset("golden-hour", "Golden hour", "Sun-warmed tones at the edge of the day.", {
    brightness: 0.05,
    saturation: 0.12,
    warmth: 0.34,
    tint: 0.04,
    highlights: -0.1,
    vignette: 0.08,
  }),
];

export function presetById(id: string | null | undefined): AdjustmentPreset | undefined {
  if (!id) return undefined;
  return adjustmentPresets.find((entry) => entry.id === id);
}

export function presetAdjustments(id: string): PhotoAdjustments {
  const match = presetById(id);
  if (!match) return { ...neutralAdjustments };
  return clampAdjustments({ ...match.adjustments, presetId: match.id });
}

export function isNeutralAdjustments(input: PhotoAdjustments): boolean {
  const clamped = clampAdjustments(input);
  return adjustmentKeys.every((key) => {
    const value = clamped[key];
    return typeof value === "boolean" ? value === false : Math.abs(value) < 0.0001;
  });
}

export function adjustmentsEqual(left: PhotoAdjustments, right: PhotoAdjustments): boolean {
  const a = clampAdjustments(left);
  const b = clampAdjustments(right);
  return adjustmentKeys.every((key) => a[key] === b[key]);
}

/* -------------------------------------------------------------------------- */
/* Colour helpers                                                             */
/* -------------------------------------------------------------------------- */

export function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const LUMA = { r: 0.2126, g: 0.7152, b: 0.0722 } as const;

/** Rec.709 luminance in linear-light sRGB. */
export function linearLuminance(r: number, g: number, b: number): number {
  return r * LUMA.r + g * LUMA.g + b * LUMA.b;
}

export interface AutoEnhanceStats {
  medianLuminance: number;
  meanRed: number;
  meanGreen: number;
  meanBlue: number;
}

export function imageStats(data: Uint8ClampedArray | Uint8Array, sampleStep = 1): AutoEnhanceStats {
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  const histogram = new Float64Array(256);
  const step = Math.max(1, Math.floor(sampleStep)) * 4;
  for (let index = 0; index + 3 < data.length; index += step) {
    const r = data[index] ?? 0;
    const g = data[index + 1] ?? 0;
    const b = data[index + 2] ?? 0;
    const linearRed = srgbToLinear(r / 255);
    const linearGreen = srgbToLinear(g / 255);
    const linearBlue = srgbToLinear(b / 255);
    red += linearRed;
    green += linearGreen;
    blue += linearBlue;
    const luma = Math.round(
      linearToSrgb(linearLuminance(linearRed, linearGreen, linearBlue)) * 255,
    );
    histogram[luma] = (histogram[luma] ?? 0) + 1;
    count += 1;
  }
  if (count === 0) {
    return { medianLuminance: 0, meanRed: 0, meanGreen: 0, meanBlue: 0 };
  }
  let target = count / 2;
  let median = 0;
  for (let value = 0; value < 256; value += 1) {
    target -= histogram[value] ?? 0;
    if (target <= 0) {
      median = value / 255;
      break;
    }
  }
  return {
    medianLuminance: srgbToLinear(median),
    meanRed: red / count,
    meanGreen: green / count,
    meanBlue: blue / count,
  };
}

/**
 * Conservative auto-enhance: exposure normalisation plus white balance only.
 * It never touches saturation, sharpness, vignette or artistic contrast.
 */
export function autoEnhance(
  data: Uint8ClampedArray | Uint8Array,
  sampleStep = 4,
): PhotoAdjustments {
  const stats = imageStats(data, sampleStep);
  const exposure = Math.min(
    0.16,
    Math.max(-0.16, Math.log2(0.2 / Math.max(0.02, stats.medianLuminance)) * 0.25),
  );
  const cast = stats.meanBlue - stats.meanRed;
  const greenCast = stats.meanGreen - (stats.meanRed + stats.meanBlue) / 2;
  return clampAdjustments({
    brightness: Math.abs(exposure) < 0.015 ? 0 : exposure,
    warmth: Math.min(0.12, Math.max(-0.12, cast * 0.18)),
    tint: Math.min(0.1, Math.max(-0.1, -greenCast * 0.18)),
  });
}

/* -------------------------------------------------------------------------- */
/* Reference pipeline (Phase 7 libvips parity target)                         */
/* -------------------------------------------------------------------------- */

interface WorkingPixel {
  r: number;
  g: number;
  b: number;
}

function adjustLinearPixel(rgb: WorkingPixel, adjustments: PhotoAdjustments): WorkingPixel {
  let r = rgb.r;
  let g = rgb.g;
  let b = rgb.b;

  // 1. White balance in linear light.
  const warmth = adjustments.warmth;
  const tint = adjustments.tint;
  if (warmth !== 0) {
    r *= 1 + warmth * 0.32;
    b *= 1 - warmth * 0.32;
  }
  if (tint !== 0) {
    r *= 1 + tint * 0.12;
    g *= 1 - tint * 0.12;
    b *= 1 + tint * 0.12;
  }

  // 2. Exposure.
  if (adjustments.brightness !== 0) {
    const factor = 2 ** (adjustments.brightness * 1.5);
    r *= factor;
    g *= factor;
    b *= factor;
  }

  // 3. Contrast around middle grey (0.18 linear).
  if (adjustments.contrast !== 0) {
    const pivot = 0.18;
    const gamma = 2 ** (adjustments.contrast * 0.9);
    r = pivot * Math.max(0, r / pivot) ** gamma;
    g = pivot * Math.max(0, g / pivot) ** gamma;
    b = pivot * Math.max(0, b / pivot) ** gamma;
  }

  // 4. Highlights and shadows, masked by luminance.
  const luma = linearLuminance(r, g, b);
  if (adjustments.highlights !== 0) {
    const mask = smoothstep(0.45, 1, luma);
    const factor = 1 + adjustments.highlights * 0.7 * mask;
    r *= factor;
    g *= factor;
    b *= factor;
  }
  if (adjustments.shadows !== 0) {
    const mask = 1 - smoothstep(0, 0.55, luma);
    const factor = 1 + adjustments.shadows * 0.7 * mask;
    r *= factor;
    g *= factor;
    b *= factor;
  }

  // 5. Saturation and black & white.
  const finalLuma = linearLuminance(r, g, b);
  if (adjustments.blackAndWhite) {
    r = finalLuma;
    g = finalLuma;
    b = finalLuma;
  } else if (adjustments.saturation !== 0) {
    const factor = 1 + adjustments.saturation;
    r = finalLuma + (r - finalLuma) * factor;
    g = finalLuma + (g - finalLuma) * factor;
    b = finalLuma + (b - finalLuma) * factor;
  }

  return {
    r: Math.min(1, Math.max(0, r)),
    g: Math.min(1, Math.max(0, g)),
    b: Math.min(1, Math.max(0, b)),
  };
}

function sharpenDisplay(data: Float32Array, width: number, height: number, amount: number): void {
  if (amount <= 0) return;
  const copy = new Float32Array(data);
  const strength = amount * 0.85;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 3;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let samples = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const sy = Math.min(height - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx += 1) {
          const sx = Math.min(width - 1, Math.max(0, x + dx));
          const sample = (sy * width + sx) * 3;
          sumR += copy[sample] ?? 0;
          sumG += copy[sample + 1] ?? 0;
          sumB += copy[sample + 2] ?? 0;
          samples += 1;
        }
      }
      const blurR = sumR / samples;
      const blurG = sumG / samples;
      const blurB = sumB / samples;
      data[index] = (data[index] ?? 0) + ((data[index] ?? 0) - blurR) * strength;
      data[index + 1] = (data[index + 1] ?? 0) + ((data[index + 1] ?? 0) - blurG) * strength;
      data[index + 2] = (data[index + 2] ?? 0) + ((data[index + 2] ?? 0) - blurB) * strength;
    }
  }
}

export interface AdjustmentRenderOptions {
  /** Render only this many pixels on the longest edge for live previews. */
  maxEdge?: number;
}

function downsample(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  maxEdge?: number,
): { data: Uint8ClampedArray; width: number; height: number } {
  if (!maxEdge || Math.max(width, height) <= maxEdge) {
    return { data: new Uint8ClampedArray(data), width, height };
  }
  const ratio = maxEdge / Math.max(width, height);
  const nextWidth = Math.max(1, Math.round(width * ratio));
  const nextHeight = Math.max(1, Math.round(height * ratio));
  const output = new Uint8ClampedArray(nextWidth * nextHeight * 4);
  for (let y = 0; y < nextHeight; y += 1) {
    const sourceY = Math.min(height - 1, Math.floor((y / nextHeight) * height));
    for (let x = 0; x < nextWidth; x += 1) {
      const sourceX = Math.min(width - 1, Math.floor((x / nextWidth) * width));
      const source = (sourceY * width + sourceX) * 4;
      const target = (y * nextWidth + x) * 4;
      output[target] = data[source] ?? 0;
      output[target + 1] = data[source + 1] ?? 0;
      output[target + 2] = data[source + 2] ?? 0;
      output[target + 3] = data[source + 3] ?? 255;
    }
  }
  return { data: output, width: nextWidth, height: nextHeight };
}

/** Reference implementation used by the Phase 7 renderer and golden tests. */
export function applyAdjustmentsReference(
  input: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  adjustmentsInput: PhotoAdjustments,
  options: AdjustmentRenderOptions = {},
): Uint8ClampedArray {
  const adjustments = clampAdjustments(adjustmentsInput);
  const sampled = downsample(input, width, height, options.maxEdge);
  const { data, width: w, height: h } = sampled;
  const display = new Float32Array(w * h * 3);

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const index = (y * w + x) * 4;
      const linear = adjustLinearPixel(
        {
          r: srgbToLinear((data[index] ?? 0) / 255),
          g: srgbToLinear((data[index + 1] ?? 0) / 255),
          b: srgbToLinear((data[index + 2] ?? 0) / 255),
        },
        adjustments,
      );
      const target = (y * w + x) * 3;
      display[target] = linearToSrgb(linear.r);
      display[target + 1] = linearToSrgb(linear.g);
      display[target + 2] = linearToSrgb(linear.b);
    }
  }

  sharpenDisplay(display, w, h, adjustments.sharpness);

  const output = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const target = (y * w + x) * 4;
      let r = display[(y * w + x) * 3] ?? 0;
      let g = display[(y * w + x) * 3 + 1] ?? 0;
      let b = display[(y * w + x) * 3 + 2] ?? 0;
      if (adjustments.vignette > 0) {
        const dx = (x + 0.5 - w / 2) / (w / 2 || 1);
        const dy = (y + 0.5 - h / 2) / (h / 2 || 1);
        const radius = Math.min(1, Math.hypot(dx, dy) / Math.SQRT2);
        const falloff = smoothstep(0.35, 1, radius) * adjustments.vignette;
        const factor = 1 - falloff * 0.65;
        r *= factor;
        g *= factor;
        b *= factor;
      }
      output[target] = Math.round(Math.min(1, Math.max(0, r)) * 255);
      output[target + 1] = Math.round(Math.min(1, Math.max(0, g)) * 255);
      output[target + 2] = Math.round(Math.min(1, Math.max(0, b)) * 255);
      output[target + 3] = data[(y * w + x) * 4 + 3] ?? 255;
    }
  }
  return output;
}

/* -------------------------------------------------------------------------- */
/* Preview pipeline (browser Canvas2D fallback and golden comparison)          */
/* -------------------------------------------------------------------------- */

function buildToneLut(adjustments: PhotoAdjustments): Float32Array {
  const lut = new Float32Array(4096);
  for (let index = 0; index < lut.length; index += 1) {
    const linear = index / (lut.length - 1);
    let value = linear * 2 ** (adjustments.brightness * 1.5);
    if (adjustments.contrast !== 0) {
      const pivot = 0.18;
      const gamma = 2 ** (adjustments.contrast * 0.9);
      value = pivot * Math.max(0, value / pivot) ** gamma;
    }
    lut[index] = Math.min(1, Math.max(0, value));
  }
  return lut;
}

function sampleLut(lut: Float32Array, value: number): number {
  const position = Math.min(lut.length - 1, Math.max(0, Math.round(value * (lut.length - 1))));
  return lut[position] ?? 0;
}

/**
 * Independent LUT-based preview of the same specification. Used by the
 * Canvas2D fallback and by golden tests to prove preview/rendering parity.
 */
export function applyAdjustmentsPreview(
  input: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  adjustmentsInput: PhotoAdjustments,
  options: AdjustmentRenderOptions = {},
): Uint8ClampedArray {
  const adjustments = clampAdjustments(adjustmentsInput);
  const sampled = downsample(input, width, height, options.maxEdge);
  const { data, width: w, height: h } = sampled;
  const tone = buildToneLut(adjustments);
  const decode = new Float32Array(256);
  for (let value = 0; value < 256; value += 1) decode[value] = srgbToLinear(value / 255);

  const display = new Float32Array(w * h * 3);
  const warmthR = 1 + adjustments.warmth * 0.32;
  const warmthB = 1 - adjustments.warmth * 0.32;
  const tintR = 1 + adjustments.tint * 0.12;
  const tintG = 1 - adjustments.tint * 0.12;
  const tintB = 1 + adjustments.tint * 0.12;
  const saturation = 1 + adjustments.saturation;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const source = (y * w + x) * 4;
      let r = (decode[data[source] ?? 0] ?? 0) * warmthR * tintR;
      let g = (decode[data[source + 1] ?? 0] ?? 0) * tintG;
      let b = (decode[data[source + 2] ?? 0] ?? 0) * warmthB * tintB;

      r = sampleLut(tone, r);
      g = sampleLut(tone, g);
      b = sampleLut(tone, b);

      const luma = linearLuminance(r, g, b);
      if (adjustments.highlights !== 0) {
        const factor = 1 + adjustments.highlights * 0.7 * smoothstep(0.45, 1, luma);
        r *= factor;
        g *= factor;
        b *= factor;
      }
      if (adjustments.shadows !== 0) {
        const factor = 1 + adjustments.shadows * 0.7 * (1 - smoothstep(0, 0.55, luma));
        r *= factor;
        g *= factor;
        b *= factor;
      }
      const adjustedLuma = linearLuminance(r, g, b);
      if (adjustments.blackAndWhite) {
        r = adjustedLuma;
        g = adjustedLuma;
        b = adjustedLuma;
      } else if (adjustments.saturation !== 0) {
        r = adjustedLuma + (r - adjustedLuma) * saturation;
        g = adjustedLuma + (g - adjustedLuma) * saturation;
        b = adjustedLuma + (b - adjustedLuma) * saturation;
      }

      const target = (y * w + x) * 3;
      display[target] = linearToSrgb(Math.min(1, Math.max(0, r)));
      display[target + 1] = linearToSrgb(Math.min(1, Math.max(0, g)));
      display[target + 2] = linearToSrgb(Math.min(1, Math.max(0, b)));
    }
  }

  sharpenDisplay(display, w, h, adjustments.sharpness);

  const output = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const target = (y * w + x) * 4;
      let r = display[(y * w + x) * 3] ?? 0;
      let g = display[(y * w + x) * 3 + 1] ?? 0;
      let b = display[(y * w + x) * 3 + 2] ?? 0;
      if (adjustments.vignette > 0) {
        const dx = (x + 0.5 - w / 2) / (w / 2 || 1);
        const dy = (y + 0.5 - h / 2) / (h / 2 || 1);
        const radius = Math.min(1, Math.hypot(dx, dy) / Math.SQRT2);
        const factor = 1 - smoothstep(0.35, 1, radius) * adjustments.vignette * 0.65;
        r *= factor;
        g *= factor;
        b *= factor;
      }
      output[target] = Math.round(Math.min(1, Math.max(0, r)) * 255);
      output[target + 1] = Math.round(Math.min(1, Math.max(0, g)) * 255);
      output[target + 2] = Math.round(Math.min(1, Math.max(0, b)) * 255);
      output[target + 3] = data[(y * w + x) * 4 + 3] ?? 255;
    }
  }
  return output;
}

/* -------------------------------------------------------------------------- */
/* Colour difference                                                          */
/* -------------------------------------------------------------------------- */

export type LabColour = [number, number, number];

function pivotRgb(value: number): number {
  const normalised = value / 255;
  return normalised > 0.04045 ? ((normalised + 0.055) / 1.055) ** 2.4 : normalised / 12.92;
}

export function rgbToLab(r: number, g: number, b: number): LabColour {
  const red = pivotRgb(r);
  const green = pivotRgb(g);
  const blue = pivotRgb(b);
  const x = (red * 0.4124564 + green * 0.3575761 + blue * 0.1804375) / 0.95047;
  const y = red * 0.2126729 + green * 0.7151522 + blue * 0.072175;
  const z = (red * 0.0193339 + green * 0.119192 + blue * 0.9503041) / 1.08883;
  const f = (value: number) => (value > 0.008856 ? value ** (1 / 3) : 7.787 * value + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIE76 ΔE. The acceptance threshold is average ΔE ≤ 3 for golden images. */
export function deltaE76(left: LabColour, right: LabColour): number {
  return Math.hypot(left[0] - right[0], left[1] - right[1], left[2] - right[2]);
}

/** Backwards-compatible alias used by tests and docs. */
export const deltaE = deltaE76;

export interface DeltaEResult {
  average: number;
  maximum: number;
  samples: number;
}

export function averageDeltaE(
  reference: Uint8ClampedArray | Uint8Array,
  preview: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: { step?: number } = {},
): DeltaEResult {
  const step = Math.max(1, Math.floor(options.step ?? 1));
  let total = 0;
  let maximum = 0;
  let samples = 0;
  const pixels = width * height;
  for (let pixel = 0; pixel < pixels; pixel += step) {
    const index = pixel * 4;
    const left = rgbToLab(
      reference[index] ?? 0,
      reference[index + 1] ?? 0,
      reference[index + 2] ?? 0,
    );
    const right = rgbToLab(preview[index] ?? 0, preview[index + 1] ?? 0, preview[index + 2] ?? 0);
    const difference = deltaE76(left, right);
    total += difference;
    maximum = Math.max(maximum, difference);
    samples += 1;
  }
  return { average: samples > 0 ? total / samples : 0, maximum, samples };
}

export function adjustmentCacheKey(adjustments: PhotoAdjustments): string {
  const clamped = clampAdjustments(adjustments);
  return adjustmentKeys
    .map(
      (key) => `${key}:${typeof clamped[key] === "boolean" ? Number(clamped[key]) : clamped[key]}`,
    )
    .join("|");
}
