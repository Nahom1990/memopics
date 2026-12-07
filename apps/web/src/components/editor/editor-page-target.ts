import {
  coverGeometry,
  interiorGeometry,
  type DocumentElement,
  type PhotoBookDocument,
  type Spread,
} from "@photobook/document";

import type { EditorView } from "./editor-store";

export type InteriorPageMode = "left" | "right" | "both";
export type CoverPageMode = "back" | "front" | "both";

export interface InteriorPageTarget {
  kind: "interior";
  mode: InteriorPageMode;
  pages: number[];
  spreadIndex: number;
  label: string;
  defaulted: boolean;
}

export interface CoverPageTarget {
  kind: "cover";
  mode: CoverPageMode;
  sides: Array<"back" | "front">;
  label: string;
  defaulted: boolean;
}

export type PageTarget = InteriorPageTarget | CoverPageTarget;

export interface PageTargetInput {
  document: PhotoBookDocument;
  view: EditorView;
  pageMode: boolean;
  activePage: number;
  lastClickedPage: number | null;
  selectedIds: string[];
}

export function spreadForView(document: PhotoBookDocument, view: EditorView): Spread | null {
  return view.kind === "cover" ? document.cover : (document.spreads[view.index] ?? null);
}

export function pageNumberFor(
  document: PhotoBookDocument,
  spreadIndex: number,
  pageIndex: number,
): number {
  let count = 0;
  for (let index = 0; index < spreadIndex; index += 1) {
    count += document.spreads[index]?.pages.length ?? 0;
  }
  return count + pageIndex + 1;
}

export function pageNumberRange(
  document: PhotoBookDocument,
  spreadIndex: number,
): { from: number; to: number } {
  const spread = document.spreads[spreadIndex];
  const from = pageNumberFor(document, spreadIndex, 0);
  return { from, to: from + Math.max(0, (spread?.pages.length ?? 1) - 1) };
}

export function elementPageIndex(
  document: PhotoBookDocument,
  view: EditorView,
  element: DocumentElement,
): number | null {
  const x = element.x + element.w / 2;
  const y = element.y + element.h / 2;
  if (view.kind === "cover") {
    const geometry = coverGeometry(document);
    const rects = [geometry.backRect, geometry.spineRect, geometry.frontRect];
    const index = rects.findIndex(
      (rect) => x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height,
    );
    if (index < 0) return null;
    // The spine is not a design target. Treat it as the front cover so a
    // selection that straddles the fold still has a deterministic target.
    return index === 0 ? 0 : 2;
  }
  const geometry = interiorGeometry(document);
  const index = geometry.pageRects.findIndex(
    (rect) => x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height,
  );
  return index < 0 ? null : index;
}

function selectedPageIndex(input: PageTargetInput): number | null {
  const spread = spreadForView(input.document, input.view);
  if (!spread) return null;
  const selected = spread.elements.find((element) => input.selectedIds.includes(element.id));
  return selected ? elementPageIndex(input.document, input.view, selected) : null;
}

function interiorLabel(
  document: PhotoBookDocument,
  spreadIndex: number,
  mode: InteriorPageMode,
  pages: number[],
): string {
  if (mode === "both") {
    const first = pageNumberFor(document, spreadIndex, pages[0] ?? 0);
    const last = pageNumberFor(document, spreadIndex, pages.at(-1) ?? pages[0] ?? 0);
    return `Pages ${first}\u2013${last}`;
  }
  const pageIndex = pages[0] ?? 0;
  const side = mode === "right" ? "right" : "left";
  return `Page ${pageNumberFor(document, spreadIndex, pageIndex)} (${side})`;
}

function coverLabel(mode: CoverPageMode): string {
  if (mode === "both") return "Back and front cover";
  if (mode === "back") return "Back cover";
  return "Front cover";
}

export function resolvePageTarget(input: PageTargetInput): PageTarget {
  const spread = spreadForView(input.document, input.view);
  if (!spread) {
    return {
      kind: "interior",
      mode: "left",
      pages: [0],
      spreadIndex: 0,
      label: "Page 1 (left)",
      defaulted: true,
    };
  }

  if (input.view.kind === "cover") {
    const selected = selectedPageIndex(input);
    const last = input.lastClickedPage;
    const explicit =
      selected === 0 || selected === 2 ? selected : last === 0 || last === 2 ? last : null;
    const mode: CoverPageMode = explicit === 0 ? "back" : "front";
    return {
      kind: "cover",
      mode,
      sides: mode === "back" ? ["back"] : ["front"],
      label: coverLabel(mode),
      defaulted: explicit === null,
    };
  }

  const pageCount = Math.max(1, spread.pages.length);
  const fallback = 0;
  const selected = selectedPageIndex(input);
  const pageModePage =
    input.pageMode && Number.isInteger(input.activePage)
      ? Math.max(0, Math.min(pageCount - 1, input.activePage))
      : null;
  const last =
    input.lastClickedPage !== null &&
    input.lastClickedPage >= 0 &&
    input.lastClickedPage < pageCount
      ? input.lastClickedPage
      : null;
  const pageIndex = selected ?? pageModePage ?? last ?? fallback;
  const mode: InteriorPageMode = pageCount === 1 ? "left" : pageIndex === 0 ? "left" : "right";
  return {
    kind: "interior",
    mode,
    pages: [pageIndex],
    spreadIndex: input.view.index,
    label: interiorLabel(input.document, input.view.index, mode, [pageIndex]),
    defaulted: selected === null && pageModePage === null && last === null,
  };
}

export function pageTargetForMode(
  input: PageTargetInput,
  mode: InteriorPageMode | CoverPageMode,
): PageTarget {
  const resolved = resolvePageTarget(input);
  if (resolved.kind === "cover") {
    const coverMode = mode === "back" || mode === "front" || mode === "both" ? mode : resolved.mode;
    return {
      kind: "cover",
      mode: coverMode,
      sides: coverMode === "both" ? ["back", "front"] : coverMode === "back" ? ["back"] : ["front"],
      label: coverLabel(coverMode),
      defaulted: false,
    };
  }
  const spread = spreadForView(input.document, input.view);
  const pageCount = Math.max(1, spread?.pages.length ?? 1);
  const spreadIndex = input.view.kind === "interior" ? input.view.index : 0;
  const interiorMode =
    mode === "left" || mode === "right" || mode === "both" ? mode : resolved.mode;
  if (pageCount === 1) {
    return {
      kind: "interior",
      mode: "left",
      pages: [0],
      spreadIndex,
      label: interiorLabel(input.document, spreadIndex, "left", [0]),
      defaulted: false,
    };
  }
  const pages =
    interiorMode === "both"
      ? Array.from({ length: pageCount }, (_, index) => index)
      : [interiorMode === "right" ? pageCount - 1 : 0];
  return {
    kind: "interior",
    mode: interiorMode,
    pages,
    spreadIndex,
    label: interiorLabel(input.document, spreadIndex, interiorMode, pages),
    defaulted: false,
  };
}

export function targetForLayoutKind(
  input: PageTargetInput,
  kind: "one-page" | "spread" | "cover",
  preferred: InteriorPageMode | CoverPageMode,
): PageTarget {
  const resolved = resolvePageTarget(input);
  if (kind === "spread") {
    return pageTargetForMode(input, resolved.kind === "cover" ? resolved.mode : "both");
  }
  if (kind === "cover") {
    return pageTargetForMode(input, resolved.kind === "cover" ? preferred : "both");
  }
  return pageTargetForMode(input, resolved.kind === "cover" ? resolved.mode : preferred);
}

export function pageIndexForPoint(
  document: PhotoBookDocument,
  view: EditorView,
  xMm: number,
  yMm: number,
): number | null {
  if (view.kind === "cover") {
    const geometry = coverGeometry(document);
    const rects = [geometry.backRect, geometry.spineRect, geometry.frontRect];
    const index = rects.findIndex(
      (rect) =>
        xMm >= rect.x && xMm <= rect.x + rect.width && yMm >= rect.y && yMm <= rect.y + rect.height,
    );
    if (index < 0) return null;
    return index === 0 ? 0 : 2;
  }
  const geometry = interiorGeometry(document);
  const index = geometry.pageRects.findIndex(
    (rect) =>
      xMm >= rect.x && xMm <= rect.x + rect.width && yMm >= rect.y && yMm <= rect.y + rect.height,
  );
  return index < 0 ? null : index;
}
