import {
  coverGeometry,
  interiorGeometry,
  pagesPerSpread,
  type PhotoBookDocument,
  type RectMm,
  type Spread,
} from "@photobook/document";

import type { ViewerBinding } from "./config";
import type { ViewerState } from "./state-machine";

export type PageFaceName = "front" | "back" | "left" | "right" | "single";

export interface SpreadFrame {
  kind: "cover" | "interior";
  widthMm: number;
  heightMm: number;
  originXMm: number;
  originYMm: number;
  /** Full geometry page rects passed to SpreadScene (cover wrap has three). */
  pageRects: RectMm[];
  spineXMm: number | null;
}

export interface FaceFrame {
  kind: "cover" | "interior";
  /** Trim rect selected for this face. */
  rect: RectMm;
  clipRect: RectMm;
  widthMm: number;
  heightMm: number;
  originXMm: number;
  originYMm: number;
  /** Full spread/cover rects; SpreadScene needs these for wrap backgrounds. */
  pageRects: RectMm[];
}

export interface BookGeometry {
  binding: ViewerBinding;
  pagesPerSpread: number;
  trimWidthMm: number;
  trimHeightMm: number;
  pageAspect: number;
  spreadWidthMm: number;
  spreadHeightMm: number;
  openAspect: number;
  coverWrapWidthMm: number;
  coverWrapHeightMm: number;
  spineWidthMm: number;
}

export interface FittedBook {
  pageWidthPx: number;
  pageHeightPx: number;
  spreadWidthPx: number;
  bookHeightPx: number;
}

export function bookGeometry(document: PhotoBookDocument): BookGeometry {
  const interior = interiorGeometry(document);
  const cover = coverGeometry(document);
  return {
    binding: document.product.binding,
    pagesPerSpread: pagesPerSpread(document),
    trimWidthMm: document.product.trimWidthMm,
    trimHeightMm: document.product.trimHeightMm,
    pageAspect: document.product.trimWidthMm / Math.max(0.001, document.product.trimHeightMm),
    spreadWidthMm: interior.spreadWidthMm,
    spreadHeightMm: interior.spreadHeightMm,
    openAspect: interior.spreadWidthMm / Math.max(0.001, interior.spreadHeightMm),
    coverWrapWidthMm: cover.widthMm,
    coverWrapHeightMm: cover.heightMm,
    spineWidthMm: cover.spineWidthMm,
  };
}

/**
 * Spread frame used by the reusable overview/admin `SpreadView`. Kept
 * identical to the pre-5D frame calculation so existing previews do not shift.
 */
export function spreadFrameFor(document: PhotoBookDocument, spread: Spread): SpreadFrame {
  if (spread.kind === "cover") {
    const cover = coverGeometry(document);
    const left = cover.backRect.x;
    const top = cover.backRect.y;
    const right = cover.frontRect.x + cover.frontRect.width;
    return {
      kind: "cover",
      widthMm: right - left,
      heightMm: cover.backRect.height,
      originXMm: left,
      originYMm: top,
      pageRects: cover.pageRects.map((rect) => ({ ...rect })),
      spineXMm: cover.spineRect.x + cover.spineRect.width / 2 - left,
    };
  }
  const interior = interiorGeometry(document);
  return {
    kind: "interior",
    widthMm: interior.spreadWidthMm,
    heightMm: interior.spreadHeightMm,
    originXMm: 0,
    originYMm: 0,
    pageRects: interior.pageRects.map((rect) => ({ ...rect })),
    spineXMm: interior.spreadWidthMm / 2,
  };
}

/** Resolve one trimmed page/cover face for the viewer's PageFace renderer. */
export function faceFrameFor(
  document: PhotoBookDocument,
  spread: Spread,
  face: PageFaceName,
): FaceFrame {
  if (spread.kind === "cover") {
    const cover = coverGeometry(document);
    const rect = face === "back" ? cover.backRect : cover.frontRect;
    return {
      kind: "cover",
      rect: { ...rect },
      clipRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      widthMm: rect.width,
      heightMm: rect.height,
      originXMm: rect.x,
      originYMm: rect.y,
      pageRects: cover.pageRects.map((entry) => ({ ...entry })),
    };
  }
  const interior = interiorGeometry(document);
  const index = interior.pagesPerSpread === 1 ? 0 : face === "right" ? 1 : 0;
  const rect = interior.pageRects[index] ?? interior.pageRects[0]!;
  return {
    kind: "interior",
    rect: { ...rect },
    clipRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    widthMm: rect.width,
    heightMm: rect.height,
    originXMm: rect.x,
    originYMm: rect.y,
    pageRects: interior.pageRects.map((entry) => ({ ...entry })),
  };
}

/**
 * Closed front covers sit over the right half of the open spread and closed
 * back covers over the left half, mirroring a physical book viewed from each
 * side. Opening the front translates right and opening the back translates
 * left by half a page width. Single-page (wire-o) spreads do not shift.
 */
export function bookShiftMm(
  state: ViewerState,
  pageWidthMm: number,
  pagesPerSpread: number,
): number {
  if (pagesPerSpread !== 2) return 0;
  if (state.kind === "front") return -pageWidthMm / 2;
  if (state.kind === "back") return pageWidthMm / 2;
  return 0;
}

export function bookShiftDeltaMm(
  from: ViewerState,
  to: ViewerState,
  pageWidthMm: number,
  pagesPerSpread: number,
): number {
  return (
    bookShiftMm(to, pageWidthMm, pagesPerSpread) - bookShiftMm(from, pageWidthMm, pagesPerSpread)
  );
}

/**
 * Fit the open spread inside the measured stage while preserving the exact
 * page trim aspect ratio for every catalog size and binding.
 */
export function fitBookToStage(input: {
  viewportWidth: number;
  viewportHeight: number;
  paddingPx: number;
  geometry: Pick<BookGeometry, "pageAspect" | "pagesPerSpread">;
  minPageWidthPx?: number;
  maxPageWidthPx?: number;
}): FittedBook {
  const usableWidth = Math.max(1, input.viewportWidth - input.paddingPx * 2);
  const usableHeight = Math.max(1, input.viewportHeight - input.paddingPx * 2);
  const pages = Math.max(1, input.geometry.pagesPerSpread);
  const aspect = Math.max(0.0001, input.geometry.pageAspect);
  const widthForHeight = usableHeight * aspect;
  let pageWidthPx = Math.min(usableWidth / pages, widthForHeight);
  if (input.maxPageWidthPx !== undefined) pageWidthPx = Math.min(pageWidthPx, input.maxPageWidthPx);
  if (input.minPageWidthPx !== undefined) pageWidthPx = Math.max(pageWidthPx, input.minPageWidthPx);
  const pageHeightPx = pageWidthPx / aspect;
  return {
    pageWidthPx,
    pageHeightPx,
    spreadWidthPx: pageWidthPx * pages,
    bookHeightPx: pageHeightPx,
  };
}

/** Binding edge stack thickness in CSS pixels, derived from the page count. */
export function edgeStackThicknessMm(pageCount: number, binding: ViewerBinding): number {
  const perPage = binding === "hardcover" ? 0.28 : binding === "layflat" ? 0.12 : 0.09;
  return Math.max(1.5, Math.min(22, pageCount * perPage));
}
