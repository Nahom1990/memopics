import { coverGeometry, interiorGeometry, type RectMm } from "./units";
import type { DocumentElement, PhotoBookDocument, Spread } from "./types";

export type ClipMode = "print" | "preview";

export interface ElementPlacement {
  box: RectMm;
  visible: RectMm | null;
  visibleFraction: number;
  placement: "inside" | "partly-outside" | "completely-outside";
}

/**
 * Bounding box after rotating an element around its top-left corner, matching
 * Konva and the Phase 7 renderer contract.
 */
export function rotatedElementBox(element: {
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
}): RectMm {
  const radians = (element.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const points = [
    [0, 0],
    [element.w, 0],
    [0, element.h],
    [element.w, element.h],
  ].map(([x, y]) => ({
    x: element.x + x! * cos - y! * sin,
    y: element.y + x! * sin + y! * cos,
  }));
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return {
    x: left,
    y: top,
    width: Math.max(0, Math.max(...xs) - left),
    height: Math.max(0, Math.max(...ys) - top),
  };
}

export function intersectRects(first: RectMm, second: RectMm): RectMm | null {
  const left = Math.max(first.x, second.x);
  const top = Math.max(first.y, second.y);
  const right = Math.min(first.x + first.width, second.x + second.width);
  const bottom = Math.min(first.y + first.height, second.y + second.height);
  if (right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * The outer printable rectangle for a spread. The fold and spine are internal
 * boundaries and never clip. Editor surfaces include bleed; preview and print
 * output clip at trim.
 */
export function spreadClipRect(
  document: PhotoBookDocument,
  spread: Spread,
  mode: ClipMode = "print",
): RectMm {
  if (spread.kind === "cover") {
    const geometry = coverGeometry(document);
    if (mode === "preview") {
      return {
        x: geometry.backRect.x,
        y: geometry.backRect.y,
        width: geometry.frontRect.x + geometry.frontRect.width - geometry.backRect.x,
        height: geometry.backRect.height,
      };
    }
    return {
      x: 0,
      y: 0,
      width: geometry.widthMm,
      height: geometry.heightMm,
    };
  }
  const geometry = interiorGeometry(document);
  if (mode === "preview") {
    return {
      x: 0,
      y: 0,
      width: geometry.spreadWidthMm,
      height: geometry.spreadHeightMm,
    };
  }
  return {
    x: -geometry.bleedMm,
    y: -geometry.bleedMm,
    width: geometry.spreadWidthMm + geometry.bleedMm * 2,
    height: geometry.spreadHeightMm + geometry.bleedMm * 2,
  };
}

export function elementPlacement(element: DocumentElement, clip: RectMm): ElementPlacement {
  const box = rotatedElementBox(element);
  const visible = intersectRects(box, clip);
  const area = Math.max(0.0001, box.width * box.height);
  const visibleFraction = visible ? (visible.width * visible.height) / area : 0;
  return {
    box,
    visible,
    visibleFraction: Math.max(0, Math.min(1, visibleFraction)),
    placement:
      visibleFraction >= 0.999
        ? "inside"
        : visibleFraction > 0
          ? "partly-outside"
          : "completely-outside",
  };
}

/** Visible fraction of a photo frame's rotated box inside the printable area. */
export function photoVisibleFraction(
  document: PhotoBookDocument,
  spread: Spread,
  element: DocumentElement,
  mode: ClipMode = "preview",
): number {
  return elementPlacement(element, spreadClipRect(document, spread, mode)).visibleFraction;
}
