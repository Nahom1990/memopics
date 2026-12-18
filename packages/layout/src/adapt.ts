import type { LayoutDefinition, LayoutFrame, LayoutTextSlot } from "./types";

export type AspectFitMode = "contain" | "cover" | "stretch";
export type AspectFitAlign = "start" | "center" | "end";

export interface Size2D {
  width: number;
  height: number;
}

export interface AspectFitInput {
  source: Size2D;
  target: Size2D;
  mode?: AspectFitMode;
  align?: AspectFitAlign;
}

export interface AspectFitResult {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  mode: AspectFitMode;
  /** True when the fitted source exceeds the target box on that axis. */
  overflowX: boolean;
  overflowY: boolean;
}

function positive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function alignOffset(free: number, align: AspectFitAlign): number {
  if (align === "start") return 0;
  if (align === "end") return free;
  return free / 2;
}

/**
 * Fit a source rectangle into a target rectangle without distorting it.
 * `contain` keeps the whole source visible inside the target; `cover` fills
 * the target and centres the overflow; `stretch` maps each axis independently.
 */
export function aspectFit(input: AspectFitInput): AspectFitResult {
  const sourceWidth = positive(input.source.width, 1);
  const sourceHeight = positive(input.source.height, 1);
  const targetWidth = positive(input.target.width, 1);
  const targetHeight = positive(input.target.height, 1);
  const mode = input.mode ?? "contain";
  const align = input.align ?? "center";

  if (mode === "stretch") {
    return {
      x: 0,
      y: 0,
      width: targetWidth,
      height: targetHeight,
      scaleX: targetWidth / sourceWidth,
      scaleY: targetHeight / sourceHeight,
      mode,
      overflowX: false,
      overflowY: false,
    };
  }

  const fitScale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const coverScale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const scale = mode === "cover" ? coverScale : fitScale;
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  return {
    x: alignOffset(targetWidth - width, align),
    y: alignOffset(targetHeight - height, align),
    width,
    height,
    scaleX: scale,
    scaleY: scale,
    mode,
    overflowX: width > targetWidth + 1e-6,
    overflowY: height > targetHeight + 1e-6,
  };
}

export interface AdaptLayoutOptions {
  widthMm: number;
  heightMm: number;
  /** Uniform safe margin kept on all four edges. */
  marginMm?: number;
  mode?: AspectFitMode;
  /** Source aspect ratio when the layout has no authored aspectRatio. */
  sourceAspectRatio?: number;
}

export interface AdaptedLayoutFrame extends LayoutFrame {
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
}

export interface AdaptedLayoutTextSlot extends LayoutTextSlot {
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
}

export interface AdaptedLayout {
  layoutId: string;
  widthMm: number;
  heightMm: number;
  marginMm: number;
  content: AspectFitResult;
  frames: AdaptedLayoutFrame[];
  textSlots: AdaptedLayoutTextSlot[];
}

function mapFrame(
  frame: LayoutFrame,
  fit: AspectFitResult,
  marginMm: number,
  widthMm: number,
  heightMm: number,
): AdaptedLayoutFrame {
  const rawX = marginMm + fit.x + frame.x * fit.width;
  const rawY = marginMm + fit.y + frame.y * fit.height;
  const rawW = frame.w * fit.width;
  const rawH = frame.h * fit.height;
  const xMm = clamp(rawX, marginMm, widthMm - marginMm);
  const yMm = clamp(rawY, marginMm, heightMm - marginMm);
  const right = clamp(rawX + rawW, xMm, widthMm - marginMm);
  const bottom = clamp(rawY + rawH, yMm, heightMm - marginMm);
  return {
    ...frame,
    xMm,
    yMm,
    wMm: Math.max(0.1, right - xMm),
    hMm: Math.max(0.1, bottom - yMm),
  };
}

/**
 * Adapt a library layout to a physical page or spread. Frames are returned in
 * both library coordinates and millimetres, deterministically clamped to the
 * printable rectangle.
 */
export function adaptLayout(layout: LayoutDefinition, options: AdaptLayoutOptions): AdaptedLayout {
  const widthMm = positive(options.widthMm, 1);
  const heightMm = positive(options.heightMm, 1);
  const marginMm = clamp(options.marginMm ?? 0, 0, Math.min(widthMm, heightMm) / 2);
  const contentWidth = Math.max(0.1, widthMm - marginMm * 2);
  const contentHeight = Math.max(0.1, heightMm - marginMm * 2);
  const mode = options.mode ?? layout.aspectFit ?? "contain";
  const sourceAspectRatio =
    layout.aspectRatio && layout.aspectRatio > 0
      ? layout.aspectRatio
      : options.sourceAspectRatio && options.sourceAspectRatio > 0
        ? options.sourceAspectRatio
        : contentWidth / contentHeight;
  const fit = aspectFit({
    source: { width: sourceAspectRatio, height: 1 },
    target: { width: contentWidth, height: contentHeight },
    mode,
  });
  return {
    layoutId: layout.id,
    widthMm,
    heightMm,
    marginMm,
    content: fit,
    frames: layout.frames.map((frame) => mapFrame(frame, fit, marginMm, widthMm, heightMm)),
    textSlots: (layout.textSlots ?? []).map((slot) => ({
      ...slot,
      ...mapFrame(slot, fit, marginMm, widthMm, heightMm),
    })),
  };
}
