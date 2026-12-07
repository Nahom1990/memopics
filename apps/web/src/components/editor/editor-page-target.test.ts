import { createStarterDocument, interiorGeometry } from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { beforeEach, describe, expect, it } from "vitest";

import {
  elementPageIndex,
  pageNumberFor,
  pageNumberRange,
  pageTargetForMode,
  resolvePageTarget,
} from "./editor-page-target";
import { useEditorStore } from "./editor-store";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

function input(overrides: Partial<Parameters<typeof resolvePageTarget>[0]> = {}) {
  const state = useEditorStore.getState();
  return {
    document: state.document!,
    view: state.view,
    pageMode: state.pageMode,
    activePage: state.activePage,
    lastClickedPage: state.lastClickedPage,
    selectedIds: state.selectedIds,
    ...overrides,
  };
}

beforeEach(() => {
  useEditorStore.getState().initialize(
    "project-test",
    createStarterDocument({
      projectId: "project-test",
      title: "Page target test",
      config,
      photos: Array.from({ length: 12 }, (_, index) => ({
        id: `photo-${index}`,
        width: 2400,
        height: 1600,
        dpi: 300,
      })),
      now: "2026-12-04T00:00:00.000Z",
    }),
  );
  useEditorStore.getState().setView({ kind: "interior", index: 1 });
});

describe("page target resolution", () => {
  it("defaults to the left page and says so", () => {
    const target = resolvePageTarget(input());
    expect(target).toMatchObject({
      kind: "interior",
      mode: "left",
      pages: [0],
      defaulted: true,
    });
    if (target.kind === "interior") expect(target.label).toBe("Page 3 (left)");
  });

  it("uses the last clicked page before falling back", () => {
    const target = resolvePageTarget(input({ lastClickedPage: 1 }));
    expect(target).toMatchObject({ kind: "interior", mode: "right", pages: [1], defaulted: false });
    if (target.kind === "interior") expect(target.label).toBe("Page 4 (right)");
  });

  it("uses the page of the selected element first", () => {
    const document = useEditorStore.getState().document!;
    const geometry = interiorGeometry(document);
    const right = geometry.pageRects[1]!;
    const element = document.spreads[1]!.elements.find((entry) => {
      const centerX = entry.x + entry.w / 2;
      return centerX >= right.x && centerX <= right.x + right.width;
    })!;
    const target = resolvePageTarget(input({ selectedIds: [element.id], lastClickedPage: 0 }));
    expect(target).toMatchObject({ kind: "interior", mode: "right", pages: [1] });
  });

  it("can target both pages or both cover sides", () => {
    const both = pageTargetForMode(input({ lastClickedPage: 1 }), "both");
    expect(both).toMatchObject({ kind: "interior", mode: "both", pages: [0, 1] });

    useEditorStore.getState().setView({ kind: "cover" });
    const cover = pageTargetForMode(input(), "both");
    expect(cover).toMatchObject({
      kind: "cover",
      mode: "both",
      sides: ["back", "front"],
    });
    const back = pageTargetForMode(input(), "back");
    expect(back).toMatchObject({ kind: "cover", mode: "back", sides: ["back"] });
  });

  it("maps element centres to page indices and numbers", () => {
    const document = useEditorStore.getState().document!;
    const geometry = interiorGeometry(document);
    const left = geometry.pageRects[0]!;
    const right = geometry.pageRects[1]!;
    const view = { kind: "interior" as const, index: 1 };
    const leftElement = document.spreads[1]!.elements.find((entry) => {
      const x = entry.x + entry.w / 2;
      return x >= left.x && x <= left.x + left.width;
    })!;
    const rightElement = document.spreads[1]!.elements.find((entry) => {
      const x = entry.x + entry.w / 2;
      return x >= right.x && x <= right.x + right.width;
    })!;
    expect(elementPageIndex(document, view, leftElement)).toBe(0);
    expect(elementPageIndex(document, view, rightElement)).toBe(1);
    expect(pageNumberFor(document, 1, 0)).toBe(3);
    expect(pageNumberRange(document, 1)).toEqual({ from: 3, to: 4 });
  });
});
