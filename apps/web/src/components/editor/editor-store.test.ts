import { createStarterDocument, type PhotoBookDocument } from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { beforeEach, describe, expect, it } from "vitest";

import { useEditorStore } from "./editor-store";

const config: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

function starter(): PhotoBookDocument {
  return createStarterDocument({
    projectId: "project-test",
    title: "Editor store test",
    config,
    photos: Array.from({ length: 12 }, (_, index) => ({
      id: `photo-${index}`,
      width: 2400,
      height: 1600,
      dpi: 300,
    })),
    now: "2026-12-04T00:00:00.000Z",
  });
}

function spreadElements() {
  return useEditorStore.getState().document!.spreads[0]!.elements;
}

beforeEach(() => {
  useEditorStore.getState().initialize("project-test", starter());
});

describe("editor store edits", () => {
  it("adds text, selects it, and supports undo and redo", () => {
    const before = spreadElements().length;
    useEditorStore.getState().addText("Hello Ethiopia");

    let state = useEditorStore.getState();
    expect(state.document!.spreads[0]!.elements).toHaveLength(before + 1);
    expect(state.selectedIds).toHaveLength(1);
    expect(state.saveStatus).toBe("unsaved");

    state.undo();
    state = useEditorStore.getState();
    expect(state.document!.spreads[0]!.elements).toHaveLength(before);
    expect(state.selectedIds).toHaveLength(0);

    state.redo();
    state = useEditorStore.getState();
    expect(state.document!.spreads[0]!.elements).toHaveLength(before + 1);
    expect(state.historyItems).toHaveLength(1);
  });

  it("moves the selection and ignores movement while locked", () => {
    const element = spreadElements().find((entry) => entry.type === "photo-frame")!;
    const original = { x: element.x, y: element.y };
    const store = useEditorStore.getState();
    store.setSelection([element.id]);
    store.nudge(5, 2);

    let moved = spreadElements().find((entry) => entry.id === element.id)!;
    expect(moved.x).toBeCloseTo(original.x + 5);
    expect(moved.y).toBeCloseTo(original.y + 2);

    useEditorStore.getState().toggleLockSelected();
    useEditorStore.getState().nudge(5, 5);
    moved = spreadElements().find((entry) => entry.id === element.id)!;
    expect(moved).toMatchObject({ x: original.x + 5, y: original.y + 2, locked: true });

    useEditorStore.getState().toggleLockSelected();
    useEditorStore.getState().nudge(1, 1);
    moved = spreadElements().find((entry) => entry.id === element.id)!;
    expect(moved.x).toBeCloseTo(original.x + 6);
    expect(moved.y).toBeCloseTo(original.y + 3);
  });

  it("duplicates and deletes the selected element", () => {
    const element = spreadElements()[0]!;
    const before = spreadElements().length;
    useEditorStore.getState().setSelection([element.id]);
    useEditorStore.getState().duplicateSelected();

    let state = useEditorStore.getState();
    expect(state.document!.spreads[0]!.elements).toHaveLength(before + 1);
    expect(state.selectedIds).toHaveLength(1);
    expect(state.selectedIds[0]).not.toBe(element.id);

    state.removeSelected();
    state = useEditorStore.getState();
    expect(state.document!.spreads[0]!.elements).toHaveLength(before);
    expect(state.selectedIds).toHaveLength(0);
  });

  it("copies and pastes with an offset and fresh ids", () => {
    const element = spreadElements()[0]!;
    const before = spreadElements().length;
    useEditorStore.getState().setSelection([element.id]);
    useEditorStore.getState().copySelected();
    useEditorStore.getState().paste();

    const state = useEditorStore.getState();
    const pasted = state.document!.spreads[0]!.elements.at(-1)!;
    expect(state.document!.spreads[0]!.elements).toHaveLength(before + 1);
    expect(pasted.id).not.toBe(element.id);
    expect(pasted.x).toBeCloseTo(element.x + 8);
    expect(pasted.y).toBeCloseTo(element.y + 8);
  });

  it("adds, duplicates and removes spreads while keeping the view valid", () => {
    const initial = useEditorStore.getState().document!.spreads.length;
    useEditorStore.getState().addSpread();

    let state = useEditorStore.getState();
    expect(state.document!.spreads).toHaveLength(initial + 1);
    expect(state.view).toEqual({ kind: "interior", index: 1 });

    state.duplicateSpread();
    state = useEditorStore.getState();
    expect(state.document!.spreads).toHaveLength(initial + 2);
    expect(state.view).toEqual({ kind: "interior", index: 2 });

    state.removeSpread();
    state = useEditorStore.getState();
    expect(state.document!.spreads).toHaveLength(initial + 1);
    expect(state.view).toEqual({ kind: "interior", index: 2 });
  });

  it("shows a notice and keeps history untouched when a command is invalid", () => {
    const state = useEditorStore.getState();
    const spreadCount = state.document!.spreads.length;
    const historyBefore = state.historyItems.length;
    const applied = state.execute({
      type: "remove-spread",
      spreadId: state.document!.cover.id,
    });

    const after = useEditorStore.getState();
    expect(applied).toBe(false);
    expect(after.document!.spreads).toHaveLength(spreadCount);
    expect(after.notice).toContain("cover cannot be removed");
    expect(after.historyItems).toHaveLength(historyBefore);
  });
});

describe("editor store navigation", () => {
  it("clamps views, pages and zoom to the document", () => {
    const store = useEditorStore.getState();
    store.setView({ kind: "interior", index: 999 });
    expect(useEditorStore.getState().view).toEqual({ kind: "interior", index: 11 });

    useEditorStore.getState().setPageMode(true);
    useEditorStore.getState().setActivePage(99);
    expect(useEditorStore.getState().activePage).toBe(1);
    useEditorStore.getState().setActivePage(-5);
    expect(useEditorStore.getState().activePage).toBe(0);

    useEditorStore.getState().setZoom(0);
    expect(useEditorStore.getState().zoom).toBe(0.25);
    useEditorStore.getState().setZoom(9);
    expect(useEditorStore.getState().zoom).toBe(3);
  });

  it("walks pages before spreads in one-page mode", () => {
    useEditorStore.getState().setPageMode(true);
    useEditorStore.getState().goNext();
    expect(useEditorStore.getState()).toMatchObject({
      activePage: 1,
      view: { kind: "interior", index: 0 },
    });

    useEditorStore.getState().goNext();
    expect(useEditorStore.getState()).toMatchObject({
      activePage: 0,
      view: { kind: "interior", index: 1 },
    });

    useEditorStore.getState().goPrevious();
    expect(useEditorStore.getState()).toMatchObject({
      activePage: 1,
      view: { kind: "interior", index: 0 },
    });

    useEditorStore.getState().goPrevious();
    expect(useEditorStore.getState()).toMatchObject({
      activePage: 0,
      view: { kind: "interior", index: 0 },
    });

    useEditorStore.getState().goPrevious();
    expect(useEditorStore.getState().view).toEqual({ kind: "cover" });
  });
});
