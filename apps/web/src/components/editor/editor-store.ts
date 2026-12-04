"use client";

import {
  DocumentHistory,
  blankSpreadFor,
  createId,
  coverGeometry,
  interiorGeometry,
  photoElement,
  shapeElement,
  textElement,
  type Background,
  type DocumentCommand,
  type DocumentElement,
  type HistoryItem,
  type PhotoBookDocument,
  type ShapeElement,
  type Spread,
  type ZDirection,
} from "@photobook/document";
import { create } from "zustand";

export type EditorPanel = "images" | "templates" | "layouts" | "backgrounds" | "stickers";
export type EditorView = { kind: "cover" } | { kind: "interior"; index: number };
export type SaveStatus = "saved" | "saving" | "unsaved" | "error";

interface EditorStore {
  projectId: string | null;
  document: PhotoBookDocument | null;
  history: DocumentHistory | null;
  historyItems: HistoryItem[];
  view: EditorView;
  pageMode: boolean;
  activePage: number;
  zoom: number;
  panel: EditorPanel;
  selectedIds: string[];
  clipboard: DocumentElement[];
  guidesVisible: boolean;
  historyOpen: boolean;
  saveStatus: SaveStatus;
  saveMessage: string | null;
  notice: string | null;
  initialize(projectId: string, document: PhotoBookDocument): void;
  execute(command: DocumentCommand, label?: string): boolean;
  undo(): void;
  redo(): void;
  jumpToHistory(index: number): void;
  setHistoryOpen(open: boolean): void;
  setPanel(panel: EditorPanel): void;
  setView(view: EditorView): void;
  setPageMode(enabled: boolean): void;
  setActivePage(page: number): void;
  goNext(): void;
  goPrevious(): void;
  setZoom(zoom: number): void;
  toggleGuides(): void;
  select(elementId: string, additive?: boolean): void;
  setSelection(ids: string[]): void;
  clearSelection(): void;
  addText(content?: string): void;
  addPhoto(photoId: string): void;
  addShape(shape: ShapeElement["shape"]): void;
  duplicateSelected(): void;
  removeSelected(): void;
  toggleLockSelected(): void;
  reorderSelected(direction: ZDirection): void;
  copySelected(): void;
  paste(): void;
  nudge(dxMm: number, dyMm: number): void;
  addSpread(): void;
  duplicateSpread(): void;
  removeSpread(): void;
  setBackground(background: Background): void;
  setSaveStatus(status: SaveStatus, message?: string | null): void;
  setNotice(notice: string | null): void;
}

function allElementIds(document: PhotoBookDocument | null): Set<string> {
  if (!document) return new Set();
  return new Set(
    [document.cover, ...document.spreads].flatMap((spread) =>
      spread.elements.map((element) => element.id),
    ),
  );
}

function currentSpread(state: Pick<EditorStore, "document" | "view">): Spread | null {
  if (!state.document) return null;
  if (state.view.kind === "cover") return state.document.cover;
  return state.document.spreads[state.view.index] ?? null;
}

function clampView(document: PhotoBookDocument, view: EditorView): EditorView {
  if (view.kind === "cover") return view;
  return {
    kind: "interior",
    index: Math.max(0, Math.min(document.spreads.length - 1, view.index)),
  };
}

function selectionAfter(document: PhotoBookDocument, ids: string[]): string[] {
  const existing = allElementIds(document);
  return ids.filter((id) => existing.has(id));
}

function insertion(
  document: PhotoBookDocument,
  view: EditorView,
  widthMm: number,
  heightMm: number,
) {
  if (view.kind === "cover") {
    const geometry = coverGeometry(document);
    return {
      x: geometry.frontRect.x + geometry.frontRect.width / 2 - widthMm / 2,
      y: geometry.frontRect.y + geometry.frontRect.height / 2 - heightMm / 2,
    };
  }
  const geometry = interiorGeometry(document);
  return {
    x: geometry.spreadWidthMm / 2 - widthMm / 2,
    y: geometry.spreadHeightMm / 2 - heightMm / 2,
  };
}

function currentSpreadId(state: Pick<EditorStore, "document" | "view">): string | null {
  return currentSpread(state)?.id ?? null;
}

export const useEditorStore = create<EditorStore>((set, get) => ({
  projectId: null,
  document: null,
  history: null,
  historyItems: [],
  view: { kind: "interior", index: 0 },
  pageMode: false,
  activePage: 0,
  zoom: 1,
  panel: "images",
  selectedIds: [],
  clipboard: [],
  guidesVisible: true,
  historyOpen: false,
  saveStatus: "saved",
  saveMessage: null,
  notice: null,

  initialize(projectId, document) {
    set({
      projectId,
      document,
      history: new DocumentHistory(document),
      historyItems: [],
      view: { kind: "interior", index: 0 },
      pageMode: false,
      activePage: 0,
      zoom: 1,
      selectedIds: [],
      clipboard: [],
      saveStatus: "saved",
      saveMessage: null,
      notice: null,
    });
  },

  execute(command, label) {
    const { history } = get();
    if (!history) return false;
    try {
      history.execute(command, label);
      const document = history.document;
      set((state) => ({
        document,
        historyItems: history.items(),
        selectedIds: selectionAfter(document, state.selectedIds),
        view: clampView(document, state.view),
        saveStatus: "unsaved",
        notice: null,
      }));
      return true;
    } catch (cause) {
      set({
        notice: cause instanceof Error ? cause.message : "That edit could not be applied.",
      });
      return false;
    }
  },

  undo() {
    const { history } = get();
    if (!history || !history.undo()) return;
    const document = history.document;
    set((state) => ({
      document,
      historyItems: history.items(),
      selectedIds: selectionAfter(document, state.selectedIds),
      view: clampView(document, state.view),
      saveStatus: "unsaved",
      notice: null,
    }));
  },

  redo() {
    const { history } = get();
    if (!history || !history.redo()) return;
    const document = history.document;
    set((state) => ({
      document,
      historyItems: history.items(),
      selectedIds: selectionAfter(document, state.selectedIds),
      view: clampView(document, state.view),
      saveStatus: "unsaved",
      notice: null,
    }));
  },

  jumpToHistory(index) {
    const { history } = get();
    if (!history || !history.jumpTo(index)) return;
    const document = history.document;
    set((state) => ({
      document,
      historyItems: history.items(),
      selectedIds: selectionAfter(document, state.selectedIds),
      view: clampView(document, state.view),
      saveStatus: "unsaved",
      notice: null,
    }));
  },

  setHistoryOpen(open) {
    set({ historyOpen: open });
  },
  setPanel(panel) {
    set({ panel });
  },
  setView(view) {
    set((state) => ({
      view: state.document ? clampView(state.document, view) : view,
      selectedIds: [],
      activePage: 0,
    }));
  },
  setPageMode(enabled) {
    set({ pageMode: enabled, activePage: 0, selectedIds: [] });
  },
  setActivePage(page) {
    const state = get();
    const spread = currentSpread(state);
    const max = Math.max(0, (spread?.pages.length ?? 1) - 1);
    set({ activePage: Math.max(0, Math.min(max, page)), selectedIds: [] });
  },
  goNext() {
    const state = get();
    if (!state.document) return;
    if (state.view.kind === "cover") {
      set({ view: { kind: "interior", index: 0 }, activePage: 0, selectedIds: [] });
      return;
    }
    const spread = state.document.spreads[state.view.index];
    if (state.pageMode && spread && state.activePage < spread.pages.length - 1) {
      set({ activePage: state.activePage + 1, selectedIds: [] });
      return;
    }
    if (state.view.index < state.document.spreads.length - 1) {
      set({
        view: { kind: "interior", index: state.view.index + 1 },
        activePage: 0,
        selectedIds: [],
      });
    }
  },
  goPrevious() {
    const state = get();
    if (!state.document) return;
    if (state.view.kind === "cover") return;
    if (state.pageMode && state.activePage > 0) {
      set({ activePage: state.activePage - 1, selectedIds: [] });
      return;
    }
    if (state.view.index > 0) {
      const previous = state.document.spreads[state.view.index - 1];
      set({
        view: { kind: "interior", index: state.view.index - 1 },
        activePage: state.pageMode ? Math.max(0, (previous?.pages.length ?? 1) - 1) : 0,
        selectedIds: [],
      });
      return;
    }
    set({ view: { kind: "cover" }, activePage: 0, selectedIds: [] });
  },
  setZoom(zoom) {
    set({ zoom: Math.max(0.25, Math.min(3, zoom)) });
  },
  toggleGuides() {
    set((state) => ({ guidesVisible: !state.guidesVisible }));
  },

  select(elementId, additive = false) {
    set((state) => {
      if (!additive) return { selectedIds: [elementId] };
      return state.selectedIds.includes(elementId)
        ? { selectedIds: state.selectedIds.filter((id) => id !== elementId) }
        : { selectedIds: [...state.selectedIds, elementId] };
    });
  },
  setSelection(ids) {
    set({ selectedIds: ids });
  },
  clearSelection() {
    set({ selectedIds: [] });
  },

  addText(content = "Your words") {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const geometry = insertion(state.document, state.view, 80, 22);
    const element = textElement({ content, ...geometry, w: 80, h: 22 });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id] });
    }
  },
  addPhoto(photoId) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const geometry = insertion(state.document, state.view, 90, 90);
    const element = photoElement({ photoId, ...geometry, w: 90, h: 90 });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id] });
    }
  },
  addShape(shape) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const geometry = insertion(state.document, state.view, 60, 40);
    const element = shapeElement(shape, { ...geometry, w: 60, h: 40 });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id] });
    }
  },

  duplicateSelected() {
    const state = get();
    if (!state.document || state.selectedIds.length === 0) return;
    const newIds = Object.fromEntries(state.selectedIds.map((id) => [id, createId("copy")]));
    if (state.execute({ type: "duplicate-elements", elementIds: state.selectedIds, newIds })) {
      set({ selectedIds: Object.values(newIds) });
    }
  },
  removeSelected() {
    const state = get();
    if (state.selectedIds.length === 0) return;
    if (state.execute({ type: "remove-elements", elementIds: state.selectedIds })) {
      set({ selectedIds: [] });
    }
  },
  toggleLockSelected() {
    const state = get();
    if (!state.document || state.selectedIds.length === 0) return;
    const elements = [state.document.cover, ...state.document.spreads].flatMap(
      (spread) => spread.elements,
    );
    const selected = elements.filter((element) => state.selectedIds.includes(element.id));
    const locked = selected.length > 0 && selected.every((element) => element.locked);
    state.execute({
      type: "set-element-locked",
      elementIds: state.selectedIds,
      locked: !locked,
    });
  },
  reorderSelected(direction) {
    const state = get();
    if (state.selectedIds.length === 0) return;
    state.execute({ type: "reorder-elements", elementIds: state.selectedIds, direction });
  },
  copySelected() {
    const state = get();
    if (!state.document) return;
    const elements = [state.document.cover, ...state.document.spreads]
      .flatMap((spread) => spread.elements)
      .filter((element) => state.selectedIds.includes(element.id));
    if (elements.length > 0) set({ clipboard: structuredClone(elements) });
  },
  paste() {
    const state = get();
    if (!state.document || state.clipboard.length === 0) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const elements = state.clipboard.map((element) => ({
      ...structuredClone(element),
      id: createId("paste"),
      x: element.x + 8,
      y: element.y + 8,
      locked: false,
    }));
    if (state.execute({ type: "add-elements", spreadId, elements })) {
      set({ selectedIds: elements.map((element) => element.id) });
    }
  },
  nudge(dxMm, dyMm) {
    const state = get();
    if (state.selectedIds.length === 0) return;
    state.execute({ type: "move-elements", elementIds: state.selectedIds, dxMm, dyMm });
  },

  addSpread() {
    const state = get();
    if (!state.document) return;
    const after =
      state.view.kind === "interior" ? state.document.spreads[state.view.index] : undefined;
    const spread = blankSpreadFor(state.document, after?.id);
    const command = {
      type: "add-spread" as const,
      spread,
      ...(after ? { afterSpreadId: after.id } : {}),
    };
    if (state.execute(command)) {
      const document = get().document;
      const index = document ? document.spreads.findIndex((entry) => entry.id === spread.id) : 0;
      set({
        view: { kind: "interior", index: Math.max(0, index) },
        activePage: 0,
        selectedIds: [],
      });
    }
  },
  duplicateSpread() {
    const state = get();
    if (!state.document || state.view.kind !== "interior") return;
    const spread = state.document.spreads[state.view.index];
    if (!spread) return;
    const newSpreadId = createId("spread");
    const newPageIds = spread.pages.map(() => createId("page"));
    const newElementIds = Object.fromEntries(
      spread.elements.map((element) => [element.id, createId("copy")]),
    );
    if (
      state.execute({
        type: "duplicate-spread",
        spreadId: spread.id,
        newSpreadId,
        newPageIds,
        newElementIds,
      })
    ) {
      set({
        view: { kind: "interior", index: state.view.index + 1 },
        activePage: 0,
        selectedIds: Object.values(newElementIds),
      });
    }
  },
  removeSpread() {
    const state = get();
    if (!state.document || state.view.kind !== "interior") return;
    const spread = state.document.spreads[state.view.index];
    if (!spread) return;
    if (state.execute({ type: "remove-spread", spreadId: spread.id })) {
      const document = get().document;
      set({
        view: {
          kind: "interior",
          index: document
            ? Math.max(0, Math.min(document.spreads.length - 1, state.view.index))
            : 0,
        },
        activePage: 0,
        selectedIds: [],
      });
    }
  },
  setBackground(background) {
    const state = get();
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    state.execute({ type: "set-spread-background", spreadId, background });
  },
  setSaveStatus(status, message = null) {
    set({ saveStatus: status, saveMessage: message });
  },
  setNotice(notice) {
    set({ notice });
  },
}));

export { currentSpread };
