import type { Background, PhotoBookDocument } from "./types";

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const value = hex.replace("#", "");
  return {
    r: Number.parseInt(value.slice(0, 2), 16) || 0,
    g: Number.parseInt(value.slice(2, 4), 16) || 0,
    b: Number.parseInt(value.slice(4, 6), 16) || 0,
  };
}

function channelLuminance(value: number): number {
  const channel = value / 255;
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/** WCAG contrast ratio between two hex colours (1..21). */
export function contrastRatio(left: string, right: string): number {
  const a = relativeLuminance(left);
  const b = relativeLuminance(right);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface ContrastGuidance {
  onLight: number;
  onDark: number;
  onLightPasses: boolean;
  onDarkPasses: boolean;
  message: "good" | "limited" | "poor";
}

/** Plain-language contrast guidance for the accent colour picker. */
export function accentContrastGuidance(hex: string): ContrastGuidance {
  const onLight = contrastRatio(hex, "#ffffff");
  const onDark = contrastRatio(hex, "#111827");
  const best = Math.max(onLight, onDark);
  return {
    onLight,
    onDark,
    onLightPasses: onLight >= 4.5,
    onDarkPasses: onDark >= 4.5,
    message: best >= 4.5 ? "good" : best >= 3 ? "limited" : "poor",
  };
}

export function resolveAccent(
  document: Pick<PhotoBookDocument, "theme">,
  slot: number | null | undefined,
  fallback: string,
): string {
  if (slot === null || slot === undefined) return fallback;
  return document.theme.accentColors[slot] ?? fallback;
}

export function resolveBackgroundColour(
  document: Pick<PhotoBookDocument, "theme">,
  background: Background,
): string | null {
  if (background.type === "none") return null;
  return resolveAccent(document, background.accentSlot, background.color);
}
