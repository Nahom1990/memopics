import { clampAdjustments } from "./adjustments";
import { clampCrop } from "./crop";
import { documentSchema, type Crop, type PhotoAdjustments, type PhotoBookDocument } from "./types";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, number));
}

function normaliseAsset(value: unknown): void {
  const asset = asRecord(value);
  if (!asset) return;
  if (asset.faceBoxes !== null && asset.faceBoxes !== undefined && Array.isArray(asset.faceBoxes)) {
    asset.faceBoxes = asset.faceBoxes
      .map((entry) => {
        const box = asRecord(entry);
        if (!box) return null;
        const x = clampNumber(box.x, 0, 1, 0);
        const y = clampNumber(box.y, 0, 1, 0);
        const w = clampNumber(box.w, 0.001, 1 - x, 0.001);
        const h = clampNumber(box.h, 0.001, 1 - y, 0.001);
        return { x, y, w, h };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .slice(0, 64);
  } else if (asset.faceBoxes === undefined) {
    asset.faceBoxes = null;
  }
}

function normaliseElement(value: unknown): void {
  const element = asRecord(value);
  if (!element) return;
  element.opacity = clampNumber(element.opacity, 0, 1, 1);
  element.rotation = clampNumber(element.rotation, -360, 360, 0);
  element.z = Math.max(0, Math.trunc(clampNumber(element.z, 0, 100_000, 0)));
  if (element.accentSlot === undefined) element.accentSlot = null;
  if (element.type === "photo-frame") {
    if (element.photoId === "") element.photoId = null;
    element.crop = clampCrop((asRecord(element.crop) ?? {}) as Partial<Crop>);
    element.adjustments = clampAdjustments(
      (asRecord(element.adjustments) ?? {}) as Partial<PhotoAdjustments>,
    );
  }
  if (element.type === "text") {
    const content = typeof element.content === "string" ? element.content : "Your words";
    element.content = content.slice(0, 2000);
    const style = asRecord(element.style);
    if (style) {
      style.fontSizePt = clampNumber(style.fontSizePt, 4, 240, 12);
      style.weight = Math.round(clampNumber(style.weight, 100, 900, 400));
      style.lineHeight = clampNumber(style.lineHeight, 0.6, 3, 1.25);
    }
  }
}

function normaliseBackground(value: unknown): void {
  const background = asRecord(value);
  if (!background) return;
  if (background.type === "color" || background.type === "pattern") {
    if (background.accentSlot === undefined) background.accentSlot = null;
    background.opacity = clampNumber(background.opacity, 0, 1, 1);
  }
}

function normaliseSpread(value: unknown): void {
  const spread = asRecord(value);
  if (!spread) return;
  normaliseBackground(spread.background);
  if (Array.isArray(spread.elements)) spread.elements.forEach(normaliseElement);
}

/**
 * Range-clamp user supplied document values before schema validation. The
 * server uses this at every trust boundary so a crafted payload cannot store
 * out-of-range adjustment or crop parameters.
 */
export function normaliseDocument(input: unknown): Record<string, unknown> {
  const next = structuredClone(asRecord(input));
  if (!next) throw new Error("Document must be an object.");

  const theme = asRecord(next.theme);
  if (theme) {
    const colours = Array.isArray(theme.accentColors)
      ? theme.accentColors.filter((colour): colour is string => typeof colour === "string")
      : [];
    const valid = colours.filter((colour) => /^#[0-9a-f]{6}$/i.test(colour));
    if (valid.length >= 2) theme.accentColors = valid.slice(0, 3);
    else theme.accentColors = ["#b85c38", "#2f4b3f"];
    normaliseBackground(theme.background);
  }

  const assets = asRecord(next.assets);
  if (assets) Object.values(assets).forEach(normaliseAsset);

  normaliseSpread(next.cover);
  if (Array.isArray(next.spreads)) next.spreads.forEach(normaliseSpread);

  if (Array.isArray(next.milestones)) {
    next.milestones = next.milestones
      .map((entry) => {
        const milestone = asRecord(entry);
        if (!milestone) return null;
        const label =
          typeof milestone.label === "string" ? milestone.label.trim().slice(0, 120) : "";
        if (!label) return null;
        return {
          id: typeof milestone.id === "string" ? milestone.id : `milestone-${Date.now()}`,
          label,
          step: Math.max(0, Math.trunc(clampNumber(milestone.step, 0, 100_000, 0))),
          at: typeof milestone.at === "string" ? milestone.at : new Date().toISOString(),
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .slice(0, 100);
  }

  return next;
}

export function parseDocument(input: unknown): PhotoBookDocument {
  return documentSchema.parse(normaliseDocument(input));
}
