import { createStarterDocument, interiorGeometry } from "@photobook/document";
import { layoutById, layouts } from "@photobook/layout";
import type { ProductConfig } from "@photobook/projects";
import { beforeEach, describe, expect, it } from "vitest";

import { pageTargetForMode, resolvePageTarget } from "./editor-page-target";
import { useEditorStore } from "./editor-store";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

const photos = [{ id: "photo-a", widthPx: 2400, heightPx: 1600, dpi: 300 }];

function input(overrides: Record<string, unknown> = {}) {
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
      title: "Layout target test",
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
});

describe("layout page targeting", () => {
  it("changes only the selected page and keeps the other page byte-for-byte", () => {
    useEditorStore.getState().setView({ kind: "interior", index: 1 });
    const document = useEditorStore.getState().document!;
    const spread = document.spreads[1]!;
    const geometry = interiorGeometry(document);
    const leftRect = geometry.pageRects[0]!;
    const rightRect = geometry.pageRects[1]!;
    const rightFrame = spread.elements.find((element) => {
      const x = element.x + element.w / 2;
      return x >= rightRect.x && x <= rightRect.x + rightRect.width;
    })!;
    const before = structuredClone(spread);
    const layout = layouts.find((entry) => entry.kind === "one-page" && entry.frames.length === 1)!;

    useEditorStore
      .getState()
      .applyLayout(layout, pageTargetForMode(input({ lastClickedPage: 0 }), "left"), photos);

    const after = useEditorStore.getState().document!.spreads[1]!;
    const afterRight = after.elements.find((element) => element.id === rightFrame.id);
    expect(afterRight).toEqual(rightFrame);
    const leftFrames = after.elements.filter((element) => {
      const x = element.x + element.w / 2;
      return x >= leftRect.x && x <= leftRect.x + leftRect.width;
    });
    expect(leftFrames.some((element) => element.id === rightFrame.id)).toBe(false);
    expect(after.elements.length).toBeGreaterThan(0);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().document!.spreads[1]).toEqual(before);
  });

  it("applies a spread layout to both pages and undoes exactly", () => {
    useEditorStore.getState().setView({ kind: "interior", index: 1 });
    const before = structuredClone(useEditorStore.getState().document!.spreads[1]!);
    const layout = layouts.find((entry) => entry.kind === "spread")!;
    const target = pageTargetForMode(input({ lastClickedPage: 1 }), "both");
    expect(target).toMatchObject({ kind: "interior", pages: [0, 1] });

    useEditorStore.getState().applyLayout(layout, target, photos);
    const after = useEditorStore.getState().document!.spreads[1]!;
    expect(after.elements).not.toEqual(before.elements);
    expect(after.layoutId).toBe(layout.id);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().document!.spreads[1]).toEqual(before);
  });

  it("applies one spread-wide frame that crosses the fold", () => {
    useEditorStore.getState().setView({ kind: "interior", index: 1 });
    const layout = layoutById("spread-1-1")!;
    const target = pageTargetForMode(input(), "both");
    useEditorStore.getState().applyLayout(layout, target, photos);
    const document = useEditorStore.getState().document!;
    const spread = document.spreads[1]!;
    const geometry = interiorGeometry(document);
    const frames = spread.elements.filter((element) => element.type === "photo-frame");
    expect(frames).toHaveLength(1);
    const frame = frames[0]!;
    expect(frame.x).toBeCloseTo(0, 3);
    expect(frame.w).toBeCloseTo(geometry.spreadWidthMm, 3);
    expect(frame.x).toBeLessThan(geometry.spreadWidthMm / 2);
    expect(frame.x + frame.w).toBeGreaterThan(geometry.spreadWidthMm / 2);
  });

  it("creates caption text slots with the layout and undoes them together", () => {
    useEditorStore.getState().setView({ kind: "interior", index: 1 });
    const before = structuredClone(useEditorStore.getState().document!.spreads[1]!);
    const layout = layoutById("spread-1-3")!;
    const target = pageTargetForMode(input(), "both");
    useEditorStore.getState().applyLayout(layout, target, photos);
    const after = useEditorStore.getState().document!.spreads[1]!;
    const caption = after.elements.find(
      (element) => element.type === "text" && element.content === "Add a caption",
    );
    expect(caption).toBeDefined();
    expect(after.elements.filter((element) => element.type === "photo-frame")).toHaveLength(1);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().document!.spreads[1]).toEqual(before);
  });

  it("applies a cover layout to one side and leaves the other side alone", () => {
    useEditorStore.getState().setView({ kind: "cover" });
    const before = structuredClone(useEditorStore.getState().document!.cover);
    const layout = layouts.find((entry) => entry.kind === "cover")!;
    const target = pageTargetForMode(input(), "back");
    expect(target).toMatchObject({ kind: "cover", sides: ["back"] });

    useEditorStore.getState().applyLayout(layout, target, photos);
    const after = useEditorStore.getState().document!.cover;
    expect(after.elements).not.toEqual(before.elements);
    expect(after.elements.filter((element) => element.type === "text")).toEqual(
      before.elements.filter((element) => element.type === "text"),
    );

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().document!.cover).toEqual(before);
  });

  it("reorders spreads from the overview and undoes the move", () => {
    const before = useEditorStore.getState().document!.spreads.map((spread) => spread.id);
    useEditorStore.getState().setView({ kind: "interior", index: 1 });
    useEditorStore.getState().moveSpread(3);
    const after = useEditorStore.getState().document!.spreads.map((spread) => spread.id);
    expect(after[3]).toBe(before[1]);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().document!.spreads.map((spread) => spread.id)).toEqual(before);
  });

  it("resolves the target from a right-page selection before the default", () => {
    useEditorStore.getState().setView({ kind: "interior", index: 1 });
    const target = resolvePageTarget(input({ lastClickedPage: 0, selectedIds: [] }));
    expect(target).toMatchObject({ mode: "left" });
    const right = resolvePageTarget(input({ lastClickedPage: 1 }));
    expect(right).toMatchObject({ mode: "right", pages: [1] });
  });
});
