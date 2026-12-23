import type { CSSProperties } from "react";

import { tokens } from "@photobook/ui/tokens";

export type ViewerBinding = "layflat" | "hardcover" | "wireo";

export interface BindingVisualProfile {
  boardThicknessPx: number;
  boardOverhangPx: number;
  edgeStackLayers: number;
  edgeStackDepthPx: number;
  hingeGrooveWidthPx: number;
  hingeGrooveOpacity: number;
  gutterWidthRatio: number;
  gutterOpacity: number;
  seamOpacity: number;
  seamWidthPx: number;
  coil: boolean;
  coilWidthPx: number;
  coilRingSpacingPx: number;
  coilRingThicknessPx: number;
  coilDepthPx: number;
  cornerRadiusPx: number;
}

/**
 * Every visual and motion constant of the shared book viewer lives here.
 * CSS custom properties are generated from this object in `viewerCssVariables`
 * so the stylesheet only carries structure/keyframes, never loose magic values.
 */
export const BOOK_VIEWER_CONFIG = {
  motion: {
    openMs: 800,
    closeMs: 800,
    spreadFlipMs: 600,
    jumpMs: 480,
    reducedMotionMs: 150,
    easing: "cubic-bezier(0.42, 0, 0.58, 1)",
    relaxedEasing: "cubic-bezier(0.2, 0, 0, 1)",
  },
  viewport: {
    paddingPx: 28,
    compactPaddingPx: 12,
    compactMaxWidthPx: 640,
    narrowPortraitMaxWidthPx: 640,
    maxDevicePixelRatio: 2,
    slowPageDelayMs: 320,
    rotateHintMs: 6000,
    minStageHeightPx: 180,
  },
  geometry: {
    minPageWidthPx: 96,
    maxPageWidthPx: 920,
    perspectivePx: 2200,
    coverBackfacePaper: "#f6f0e6",
    pageThicknessOpacity: 0.32,
  },
  drag: {
    distanceRatio: 0.35,
    velocityPxPerMs: 0.45,
    velocityMinDistancePx: 24,
    maxDragOffsetRatio: 0.35,
    swipeMinPx: 40,
  },
  zoom: {
    min: 1,
    max: 4,
    doubleTapScale: 2,
    doubleTapWindowMs: 320,
    doubleTapDistancePx: 28,
    panMarginPx: 32,
  },
  preload: {
    radius: 2,
    cacheLimit: 24,
  },
  shadows: {
    closed: {
      groundOpacity: 0.24,
      groundBlurPx: 26,
      groundScaleX: 0.86,
      groundScaleY: 1,
      groundYOffsetPx: 20,
      contactOpacity: 0.34,
      contactBlurPx: 10,
      contactScaleX: 0.72,
      contactHeightPx: 10,
      contactYOffsetPx: 8,
      bookShadowOpacity: 0.3,
      bookShadowBlurPx: 32,
      bookShadowYOffsetPx: 18,
    },
    open: {
      groundOpacity: 0.2,
      groundBlurPx: 34,
      groundScaleX: 0.94,
      groundScaleY: 1,
      groundYOffsetPx: 24,
      contactOpacity: 0.26,
      contactBlurPx: 12,
      contactScaleX: 0.94,
      contactHeightPx: 8,
      contactYOffsetPx: 9,
      bookShadowOpacity: 0.22,
      bookShadowBlurPx: 38,
      bookShadowYOffsetPx: 20,
    },
    bindingModifier: {
      hardcover: 1.12,
      layflat: 0.88,
      wireo: 0.82,
    },
  },
  binding: {
    hardcover: {
      boardThicknessPx: 4,
      boardOverhangPx: 5,
      edgeStackLayers: 6,
      edgeStackDepthPx: 14,
      hingeGrooveWidthPx: 18,
      hingeGrooveOpacity: 0.3,
      gutterWidthRatio: 0.045,
      gutterOpacity: 0.34,
      seamOpacity: 0,
      seamWidthPx: 0,
      coil: false,
      coilWidthPx: 0,
      coilRingSpacingPx: 0,
      coilRingThicknessPx: 0,
      coilDepthPx: 0,
      cornerRadiusPx: 3,
    },
    layflat: {
      boardThicknessPx: 1,
      boardOverhangPx: 0,
      edgeStackLayers: 2,
      edgeStackDepthPx: 4,
      hingeGrooveWidthPx: 0,
      hingeGrooveOpacity: 0,
      gutterWidthRatio: 0,
      gutterOpacity: 0,
      seamOpacity: 0.34,
      seamWidthPx: 1,
      coil: false,
      coilWidthPx: 0,
      coilRingSpacingPx: 0,
      coilRingThicknessPx: 0,
      coilDepthPx: 0,
      cornerRadiusPx: 2,
    },
    wireo: {
      boardThicknessPx: 1,
      boardOverhangPx: 0,
      edgeStackLayers: 2,
      edgeStackDepthPx: 3,
      hingeGrooveWidthPx: 0,
      hingeGrooveOpacity: 0,
      gutterWidthRatio: 0,
      gutterOpacity: 0,
      seamOpacity: 0,
      seamWidthPx: 0,
      coil: true,
      coilWidthPx: 16,
      coilRingSpacingPx: 14,
      coilRingThicknessPx: 3,
      coilDepthPx: 5,
      cornerRadiusPx: 2,
    },
  } satisfies Record<ViewerBinding, BindingVisualProfile>,
  colors: {
    light: {
      stage: tokens.colors.surface.muted,
      stageGlow: tokens.colors.surface.DEFAULT,
      surface: tokens.colors.surface.raised,
      surfaceMuted: tokens.colors.surface.muted,
      text: tokens.colors.ink[900],
      textMuted: tokens.colors.ink[600],
      border: tokens.colors.line,
      borderStrong: tokens.colors.ink[300],
      accent: tokens.colors.brand[600],
      accentSoft: tokens.colors.brand[50],
      focusRing: tokens.colors.brand[500],
      paper: tokens.colors.cream,
      paperEdge: tokens.colors.paper,
      paperEdgeDark: tokens.colors.ink[300],
      scrim: "rgba(28, 25, 23, 0.38)",
      shadow: "rgb(28 25 23)",
      leafGradient:
        "linear-gradient(90deg, rgba(28,25,23,0.0) 0%, rgba(28,25,23,0.08) 42%, rgba(28,25,23,0.2) 100%)",
      leafGradientBack:
        "linear-gradient(270deg, rgba(28,25,23,0.0) 0%, rgba(28,25,23,0.08) 42%, rgba(28,25,23,0.2) 100%)",
      coverSheen:
        "linear-gradient(90deg, rgba(255,255,255,0.24) 0%, rgba(255,255,255,0) 18%, rgba(28,25,23,0.1) 100%)",
      coilBase: "#3f454a",
      coilHighlight: "#b8c1c8",
      coilHole: "#2b2f33",
      groove: "rgba(28,25,23,0.75)",
      skeletonBase: tokens.colors.ink[200],
      skeletonShimmer: tokens.colors.surface.DEFAULT,
      errorSurface: tokens.colors.surface.raised,
      errorText: tokens.colors.ink[900],
      overlay: "rgba(28, 25, 23, 0.72)",
    },
    dark: {
      stage: tokens.colors.ink[950],
      stageGlow: tokens.colors.ink[900],
      surface: tokens.colors.ink[900],
      surfaceMuted: tokens.colors.ink[800],
      text: tokens.colors.surface.warm,
      textMuted: tokens.colors.ink[300],
      border: "rgba(255, 253, 251, 0.14)",
      borderStrong: "rgba(255, 253, 251, 0.28)",
      accent: tokens.colors.brand[300],
      accentSoft: "rgba(232, 173, 145, 0.16)",
      focusRing: tokens.colors.brand[300],
      paper: tokens.colors.cream,
      paperEdge: tokens.colors.ink[700],
      paperEdgeDark: tokens.colors.ink[950],
      scrim: "rgba(0, 0, 0, 0.55)",
      shadow: "rgb(0 0 0)",
      leafGradient:
        "linear-gradient(90deg, rgba(0,0,0,0.0) 0%, rgba(0,0,0,0.18) 42%, rgba(0,0,0,0.38) 100%)",
      leafGradientBack:
        "linear-gradient(270deg, rgba(0,0,0,0.0) 0%, rgba(0,0,0,0.18) 42%, rgba(0,0,0,0.38) 100%)",
      coverSheen:
        "linear-gradient(90deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0) 18%, rgba(0,0,0,0.24) 100%)",
      coilBase: "#a7afb5",
      coilHighlight: "#eef2f4",
      coilHole: "#1c1917",
      groove: "rgba(0,0,0,0.8)",
      skeletonBase: tokens.colors.ink[800],
      skeletonShimmer: tokens.colors.ink[600],
      errorSurface: tokens.colors.ink[900],
      errorText: tokens.colors.surface.warm,
      overlay: "rgba(0, 0, 0, 0.78)",
    },
  },
  layers: {
    ground: 0,
    book: 10,
    leaf: 20,
    chrome: 30,
    overlay: 40,
  },
  rotateHintStorageKey: "luma.book-viewer.rotate-hint",
} as const;

export type ViewerColors = (typeof BOOK_VIEWER_CONFIG.colors)["light"];
type ViewerColorSet = ViewerColors | (typeof BOOK_VIEWER_CONFIG.colors)["dark"];

function colorVariables(prefix: string, colors: ViewerColorSet): Record<string, string> {
  return {
    [`--bv-${prefix}-stage`]: colors.stage,
    [`--bv-${prefix}-stage-glow`]: colors.stageGlow,
    [`--bv-${prefix}-surface`]: colors.surface,
    [`--bv-${prefix}-surface-muted`]: colors.surfaceMuted,
    [`--bv-${prefix}-text`]: colors.text,
    [`--bv-${prefix}-text-muted`]: colors.textMuted,
    [`--bv-${prefix}-border`]: colors.border,
    [`--bv-${prefix}-border-strong`]: colors.borderStrong,
    [`--bv-${prefix}-accent`]: colors.accent,
    [`--bv-${prefix}-accent-soft`]: colors.accentSoft,
    [`--bv-${prefix}-focus-ring`]: colors.focusRing,
    [`--bv-${prefix}-paper`]: colors.paper,
    [`--bv-${prefix}-paper-edge`]: colors.paperEdge,
    [`--bv-${prefix}-paper-edge-dark`]: colors.paperEdgeDark,
    [`--bv-${prefix}-scrim`]: colors.scrim,
    [`--bv-${prefix}-shadow`]: colors.shadow,
    [`--bv-${prefix}-leaf-gradient`]: colors.leafGradient,
    [`--bv-${prefix}-leaf-gradient-back`]: colors.leafGradientBack,
    [`--bv-${prefix}-cover-sheen`]: colors.coverSheen,
    [`--bv-${prefix}-coil-base`]: colors.coilBase,
    [`--bv-${prefix}-coil-highlight`]: colors.coilHighlight,
    [`--bv-${prefix}-coil-hole`]: colors.coilHole,
    [`--bv-${prefix}-groove`]: colors.groove,
    [`--bv-${prefix}-skeleton-base`]: colors.skeletonBase,
    [`--bv-${prefix}-skeleton-shimmer`]: colors.skeletonShimmer,
    [`--bv-${prefix}-error-surface`]: colors.errorSurface,
    [`--bv-${prefix}-error-text`]: colors.errorText,
    [`--bv-${prefix}-overlay`]: colors.overlay,
  };
}

/** CSS custom properties for the viewer root, derived from the config. */
export function viewerCssVariables(): CSSProperties {
  const motion = BOOK_VIEWER_CONFIG.motion;
  const viewport = BOOK_VIEWER_CONFIG.viewport;
  const geometry = BOOK_VIEWER_CONFIG.geometry;
  const drag = BOOK_VIEWER_CONFIG.drag;
  const binding = BOOK_VIEWER_CONFIG.binding;
  return {
    ...colorVariables("light", BOOK_VIEWER_CONFIG.colors.light),
    ...colorVariables("dark", BOOK_VIEWER_CONFIG.colors.dark),
    "--bv-open-ms": `${motion.openMs}ms`,
    "--bv-close-ms": `${motion.closeMs}ms`,
    "--bv-spread-ms": `${motion.spreadFlipMs}ms`,
    "--bv-jump-ms": `${motion.jumpMs}ms`,
    "--bv-reduced-ms": `${motion.reducedMotionMs}ms`,
    "--bv-ease": motion.easing,
    "--bv-relaxed-ease": motion.relaxedEasing,
    "--bv-padding": `${viewport.paddingPx}px`,
    "--bv-compact-padding": `${viewport.compactPaddingPx}px`,
    "--bv-perspective": `${geometry.perspectivePx}px`,
    "--bv-drag-offset": String(drag.maxDragOffsetRatio),
    "--bv-hardcover-board": `${binding.hardcover.boardThicknessPx}px`,
    "--bv-hardcover-overhang": `${binding.hardcover.boardOverhangPx}px`,
    "--bv-hardcover-stack-layers": String(binding.hardcover.edgeStackLayers),
    "--bv-hardcover-stack-depth": `${binding.hardcover.edgeStackDepthPx}px`,
    "--bv-hardcover-groove-w": `${binding.hardcover.hingeGrooveWidthPx}px`,
    "--bv-hardcover-groove-o": String(binding.hardcover.hingeGrooveOpacity),
    "--bv-hardcover-gutter-w": `${binding.hardcover.gutterWidthRatio}`,
    "--bv-hardcover-gutter-o": String(binding.hardcover.gutterOpacity),
    "--bv-layflat-board": `${binding.layflat.boardThicknessPx}px`,
    "--bv-layflat-stack-depth": `${binding.layflat.edgeStackDepthPx}px`,
    "--bv-layflat-seam-w": `${binding.layflat.seamWidthPx}px`,
    "--bv-layflat-seam-o": String(binding.layflat.seamOpacity),
    "--bv-wireo-board": `${binding.wireo.boardThicknessPx}px`,
    "--bv-wireo-stack-depth": `${binding.wireo.edgeStackDepthPx}px`,
    "--bv-wireo-coil-w": `${binding.wireo.coilWidthPx}px`,
    "--bv-wireo-coil-spacing": `${binding.wireo.coilRingSpacingPx}px`,
    "--bv-wireo-coil-thickness": `${binding.wireo.coilRingThicknessPx}px`,
    "--bv-wireo-coil-depth": `${binding.wireo.coilDepthPx}px`,
    "--bv-layer-ground": String(BOOK_VIEWER_CONFIG.layers.ground),
    "--bv-layer-book": String(BOOK_VIEWER_CONFIG.layers.book),
    "--bv-layer-leaf": String(BOOK_VIEWER_CONFIG.layers.leaf),
    "--bv-layer-chrome": String(BOOK_VIEWER_CONFIG.layers.chrome),
    "--bv-layer-overlay": String(BOOK_VIEWER_CONFIG.layers.overlay),
  } as CSSProperties;
}

export function bindingProfile(binding: ViewerBinding): BindingVisualProfile {
  return BOOK_VIEWER_CONFIG.binding[binding];
}

export function stagePixelRatio(): number {
  if (typeof window === "undefined") return 1;
  const dpr = window.devicePixelRatio || 1;
  return Math.min(BOOK_VIEWER_CONFIG.viewport.maxDevicePixelRatio, Math.max(1, dpr));
}

export function compactViewport(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(`(max-width: ${BOOK_VIEWER_CONFIG.viewport.compactMaxWidthPx}px)`)
    .matches;
}
