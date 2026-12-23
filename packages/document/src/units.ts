import {
  getBinding,
  getSize,
  gutterSafeForBinding,
  spineWidthForBinding,
  type ProductConfig,
} from "@photobook/projects";

import type { PhotoBookDocument, Product, Spread } from "./types";

export const MM_PER_INCH = 25.4;
export const POINTS_PER_INCH = 72;

export function pointsToMm(points: number): number {
  return (points / POINTS_PER_INCH) * MM_PER_INCH;
}

export function mmToPoints(mm: number): number {
  return (mm / MM_PER_INCH) * POINTS_PER_INCH;
}

export interface RectMm {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GuideLine {
  id: string;
  orientation: "horizontal" | "vertical";
  positionMm: number;
  kind: "bleed" | "safe" | "spine" | "fold" | "gutter";
}

export interface InteriorGeometry {
  kind: "interior";
  /** Trim width of one page in mm. */
  pageWidthMm: number;
  pageHeightMm: number;
  spreadWidthMm: number;
  spreadHeightMm: number;
  bleedMm: number;
  safeMm: number;
  gutterMm: number;
  spineWidthMm: number;
  /** View box including bleed. Element coordinates are relative to the trim origin. */
  viewWidthMm: number;
  viewHeightMm: number;
  viewOriginXMm: number;
  viewOriginYMm: number;
  pageRects: RectMm[];
  pageCount: number;
  pagesPerSpread: number;
}

export interface CoverGeometry {
  kind: "cover";
  widthMm: number;
  heightMm: number;
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  safeMm: number;
  turnInMm: number;
  spineWidthMm: number;
  backRect: RectMm;
  spineRect: RectMm;
  frontRect: RectMm;
  pageRects: [RectMm, RectMm, RectMm];
  viewWidthMm: number;
  viewHeightMm: number;
  viewOriginXMm: number;
  viewOriginYMm: number;
}

export type CanvasGeometry = InteriorGeometry | CoverGeometry;

export function pagesPerSpread(document: Pick<PhotoBookDocument, "product">): number {
  const model = getBinding(document.product.binding).pageModel;
  return model === "single" ? 1 : 2;
}

export function interiorGeometry(document: PhotoBookDocument): InteriorGeometry {
  const { product } = document;
  const pages = pagesPerSpread(document);
  const spreadWidthMm = product.trimWidthMm * pages;
  const viewWidthMm = spreadWidthMm + product.bleedMm * 2;
  const viewHeightMm = product.trimHeightMm + product.bleedMm * 2;

  return {
    kind: "interior",
    pageWidthMm: product.trimWidthMm,
    pageHeightMm: product.trimHeightMm,
    spreadWidthMm,
    spreadHeightMm: product.trimHeightMm,
    bleedMm: product.bleedMm,
    safeMm: product.safeMm,
    gutterMm: product.gutterMm,
    spineWidthMm: 0,
    viewWidthMm,
    viewHeightMm,
    viewOriginXMm: -product.bleedMm,
    viewOriginYMm: -product.bleedMm,
    pageRects: Array.from({ length: pages }, (_, index) => ({
      x: index * product.trimWidthMm,
      y: 0,
      width: product.trimWidthMm,
      height: product.trimHeightMm,
    })),
    pageCount: product.pageCount,
    pagesPerSpread: pages,
  };
}

export function coverGeometry(document: PhotoBookDocument): CoverGeometry {
  const { product } = document;
  // Always derive from the document's product snapshot so later catalog edits
  // cannot reflow an existing cover. Legacy documents default to 12 mm.
  const turnInMm = product.coverTurnInMm ?? 12;
  const spineMm = product.spineWidthMm ?? 0;
  const widthMm = product.trimWidthMm * 2 + spineMm + product.bleedMm * 2 + turnInMm * 2;
  const heightMm = product.trimHeightMm + product.bleedMm * 2 + turnInMm * 2;
  const x = turnInMm + product.bleedMm;
  const y = turnInMm + product.bleedMm;
  const backRect = { x, y, width: product.trimWidthMm, height: product.trimHeightMm };
  const spineRect = {
    x: backRect.x + backRect.width,
    y,
    width: spineMm,
    height: product.trimHeightMm,
  };
  const frontRect = {
    x: spineRect.x + spineRect.width,
    y,
    width: product.trimWidthMm,
    height: product.trimHeightMm,
  };

  return {
    kind: "cover",
    widthMm,
    heightMm,
    trimWidthMm: product.trimWidthMm,
    trimHeightMm: product.trimHeightMm,
    bleedMm: product.bleedMm,
    safeMm: product.safeMm,
    turnInMm,
    spineWidthMm: spineMm,
    backRect,
    spineRect,
    frontRect,
    pageRects: [backRect, spineRect, frontRect],
    viewWidthMm: widthMm,
    viewHeightMm: heightMm,
    viewOriginXMm: 0,
    viewOriginYMm: 0,
  };
}

export function canvasGeometry(
  document: PhotoBookDocument,
  view: "interior" | "cover",
): CanvasGeometry {
  return view === "cover" ? coverGeometry(document) : interiorGeometry(document);
}

export function interiorGuides(document: PhotoBookDocument): GuideLine[] {
  const geometry = interiorGeometry(document);
  const half = geometry.spreadWidthMm / 2;
  const guides: GuideLine[] = [];

  for (const page of geometry.pageRects) {
    const left = page.x;
    const right = page.x + page.width;
    const top = 0;
    const bottom = page.height;
    guides.push(
      { id: `bleed-left-${page.x}`, orientation: "vertical", positionMm: left, kind: "bleed" },
      { id: `bleed-right-${page.x}`, orientation: "vertical", positionMm: right, kind: "bleed" },
      { id: `bleed-top-${page.x}`, orientation: "horizontal", positionMm: top, kind: "bleed" },
      {
        id: `bleed-bottom-${page.x}`,
        orientation: "horizontal",
        positionMm: bottom,
        kind: "bleed",
      },
      {
        id: `safe-left-${page.x}`,
        orientation: "vertical",
        positionMm: left + geometry.safeMm,
        kind: "safe",
      },
      {
        id: `safe-right-${page.x}`,
        orientation: "vertical",
        positionMm: right - geometry.safeMm,
        kind: "safe",
      },
      {
        id: `safe-top-${page.x}`,
        orientation: "horizontal",
        positionMm: top + geometry.safeMm,
        kind: "safe",
      },
      {
        id: `safe-bottom-${page.x}`,
        orientation: "horizontal",
        positionMm: bottom - geometry.safeMm,
        kind: "safe",
      },
      {
        id: `gutter-left-${page.x}`,
        orientation: "vertical",
        positionMm: left + geometry.gutterMm / 2,
        kind: "gutter",
      },
      {
        id: `gutter-right-${page.x}`,
        orientation: "vertical",
        positionMm: right - geometry.gutterMm / 2,
        kind: "gutter",
      },
    );
  }

  if (geometry.pagesPerSpread === 2) {
    guides.push(
      { id: "centre-fold", orientation: "vertical", positionMm: half, kind: "fold" },
      { id: "spine", orientation: "vertical", positionMm: half, kind: "spine" },
    );
  }

  return guides.filter(
    (guide, index, all) =>
      all.findIndex(
        (entry) => entry.orientation === guide.orientation && entry.positionMm === guide.positionMm,
      ) === index,
  );
}

export function coverGuides(document: PhotoBookDocument): GuideLine[] {
  const geometry = coverGeometry(document);
  const guides: GuideLine[] = [];

  for (const rect of geometry.pageRects) {
    guides.push(
      { id: `trim-left-${rect.x}`, orientation: "vertical", positionMm: rect.x, kind: "bleed" },
      {
        id: `trim-right-${rect.x}`,
        orientation: "vertical",
        positionMm: rect.x + rect.width,
        kind: "bleed",
      },
      {
        id: `safe-left-${rect.x}`,
        orientation: "vertical",
        positionMm: rect.x + geometry.safeMm,
        kind: "safe",
      },
      {
        id: `safe-right-${rect.x}`,
        orientation: "vertical",
        positionMm: rect.x + rect.width - geometry.safeMm,
        kind: "safe",
      },
      {
        id: `safe-top-${rect.x}`,
        orientation: "horizontal",
        positionMm: rect.y + geometry.safeMm,
        kind: "safe",
      },
      {
        id: `safe-bottom-${rect.x}`,
        orientation: "horizontal",
        positionMm: rect.y + rect.height - geometry.safeMm,
        kind: "safe",
      },
    );
  }

  guides.push(
    { id: "spine-left", orientation: "vertical", positionMm: geometry.spineRect.x, kind: "spine" },
    {
      id: "spine-right",
      orientation: "vertical",
      positionMm: geometry.spineRect.x + geometry.spineRect.width,
      kind: "spine",
    },
  );

  return guides.filter(
    (guide, index, all) =>
      all.findIndex(
        (entry) => entry.orientation === guide.orientation && entry.positionMm === guide.positionMm,
      ) === index,
  );
}

export function spreadPageCount(spread: Spread): number {
  return spread.pages.length;
}

export function productFromConfig(
  config: ProductConfig,
  paper = "Matte 170 gsm",
  rules?: Parameters<typeof getSize>[1],
): Product {
  const size = getSize(config.size, rules);
  return {
    size: config.size,
    binding: config.binding,
    coverType: config.cover,
    pageCount: config.pageCount,
    paper,
    trimWidthMm: size.trimWidthMm,
    trimHeightMm: size.trimHeightMm,
    bleedMm: size.bleedMm,
    safeMm: size.safeMm,
    gutterMm: gutterSafeForBinding(size, config.binding),
    sizeLabel: size.label,
    coverTurnInMm: size.coverTurnInMm,
    boardOverhangMm: size.boardOverhangMm,
    spineWidthMm: spineWidthForBinding(size, config.binding, rules),
    priceFactor: size.priceFactor,
    bindingLimits: size.bindingLimits,
  };
}
