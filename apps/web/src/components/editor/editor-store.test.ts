import { createStarterDocument, defaultThemes, type PhotoBookDocument } from "@photobook/document";
import { layouts } from "@photobook/layout";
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

describe("editor store stage 4b actions", () => {
  it("adds and edits stickers and QR codes", () => {
    useEditorStore.getState().addSticker("sticker-sun", "#b24f2d");
    let state = useEditorStore.getState();
    const sticker = state.document!.spreads[0]!.elements.find(
      (element) => element.type === "sticker",
    );
    expect(sticker).toMatchObject({ type: "sticker", assetId: "sticker-sun", tint: "#b24f2d" });
    expect(state.selectedIds).toEqual([sticker!.id]);

    state.updateSticker(sticker!.id, { tint: "#1d4ed8" });
    state = useEditorStore.getState();
    expect(
      state.document!.spreads[0]!.elements.find((element) => element.id === sticker!.id),
    ).toMatchObject({ tint: "#1d4ed8" });

    state.addQr("https://example.com/story");
    state = useEditorStore.getState();
    const qr = state.document!.spreads[0]!.elements.find((element) => element.type === "qr-code");
    expect(qr).toMatchObject({ type: "qr-code", url: "https://example.com/story" });
    state.updateQr(qr!.id, { foreground: "#111827" });
    expect(
      useEditorStore
        .getState()
        .document!.spreads[0]!.elements.find((element) => element.id === qr!.id),
    ).toMatchObject({ foreground: "#111827" });
  });

  it("applies a whole-book theme and a layout", () => {
    const theme = defaultThemes[1]!;
    useEditorStore.getState().applyTheme(theme);
    let state = useEditorStore.getState();
    expect(state.document!.theme.id).toBe(theme.id);

    const layout = layouts.find((entry) => entry.kind === "one-page" && entry.photoCount === 2)!;
    state.setActivePage(1);
    expect(state.applyLayout(layout)).toBe(true);
    state = useEditorStore.getState();
    expect(state.document!.spreads[0]!.layoutId).toBe(layout.id);
    expect(
      state.document!.spreads[0]!.elements.filter((element) => element.type === "photo-frame"),
    ).toHaveLength(2);
  });

  it("does not announce a spread layout that crosses an end paper", () => {
    const state = useEditorStore.getState();
    const endPaperSpread = state.document!.spreads.find((spread) =>
      spread.pages.some((page) => page.endPaper),
    );
    expect(endPaperSpread).toBeDefined();
    state.setView({
      kind: "interior",
      index: state.document!.spreads.indexOf(endPaperSpread!),
    });
    const spreadLayout = layouts.find(
      (entry) => entry.kind === "spread" && entry.photoCount === 1,
    )!;
    const applied = useEditorStore.getState().applyLayout(spreadLayout);
    const next = useEditorStore.getState();
    expect(applied).toBe(false);
    expect(next.notice).toMatch(/end paper/i);
    expect(next.document!.spreads).toEqual(state.document!.spreads);
  });

  it("reorders spreads and preserves history when adopting a server revision", () => {
    const state = useEditorStore.getState();
    const secondId = state.document!.spreads[1]!.id;
    state.setView({ kind: "interior", index: 1 });
    state.moveSpread(0);
    let next = useEditorStore.getState();
    expect(next.document!.spreads[0]!.id).toBe(secondId);
    expect(next.view).toEqual({ kind: "interior", index: 0 });

    const historyBefore = next.historyItems.length;
    const saved = { ...next.document!, revision: 7 };
    next.markSavedDocument(saved);
    next = useEditorStore.getState();
    expect(next.document!.revision).toBe(7);
    expect(next.saveStatus).toBe("saved");
    expect(next.historyItems).toHaveLength(historyBefore);
    const firstId = next.document!.spreads[0]!.id;
    next.undo();
    next = useEditorStore.getState();
    expect(next.document!.spreads[0]!.id).not.toBe(firstId);
    expect(next.document!.revision).toBe(7);
  });

  it("replaces the document from the server and clears selection", () => {
    const state = useEditorStore.getState();
    const remote = { ...state.document!, revision: 12, updatedAt: "2026-12-04T02:00:00.000Z" };
    state.select(state.document!.spreads[0]!.elements[0]!.id);
    state.replaceDocumentFromServer(remote);
    const next = useEditorStore.getState();
    expect(next.document!.revision).toBe(12);
    expect(next.selectedIds).toEqual([]);
    expect(next.view).toEqual({ kind: "interior", index: 0 });
    expect(next.saveStatus).toBe("saved");
  });
});

describe("photo assets", () => {
  it("registers a new photo in the document asset manifest", () => {
    useEditorStore.getState().setActivePage(1);
    useEditorStore.getState().addPhoto("photo-new", {
      widthPx: 3200,
      heightPx: 2400,
      dpi: 300,
    });
    const state = useEditorStore.getState();
    expect(state.document!.assets["photo-new"]).toMatchObject({
      photoId: "photo-new",
      widthPx: 3200,
      heightPx: 2400,
      dpi: 300,
    });
    expect(state.selectedIds).toHaveLength(1);
  });

  it("refuses to place elements on end papers", () => {
    const state = useEditorStore.getState();
    const before = state.document!.spreads[0]!.elements.length;
    state.setPageMode(true);
    state.setActivePage(0);
    state.addText("Nope");
    expect(useEditorStore.getState().document!.spreads[0]!.elements).toHaveLength(before);
    expect(useEditorStore.getState().notice).toContain("End papers");
  });
});
