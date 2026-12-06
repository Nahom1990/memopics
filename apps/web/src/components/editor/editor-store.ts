"use client";

import {
  DocumentHistory,
  blankSpreadFor,
  createId,
  coverGeometry,
  interiorGeometry,
  pagesPerSpread,
  photoElement,
  qrCodeElement,
  shapeElement,
  stickerElement,
  textElement,
  type Asset,
  type Background,
  type Crop,
  type DocumentCommand,
  type DocumentElement,
  type HistoryItem,
  type PhotoAdjustments,
  type PhotoBookDocument,
  type PhotoFrameElement,
  type QrCodeElement,
  type ShapeElement,
  type Spread,
  type StickerElement,
  type TextStyle,
  type Theme,
  type ZDirection,
} from "@photobook/document";
import type { CoverTarget, LayoutDefinition } from "@photobook/layout";
import { getBinding } from "@photobook/projects";
import { create } from "zustand";

export type EditorPanel =
  "images" | "templates" | "layouts" | "backgrounds" | "stickers" | "adjust";
export type EditorView = { kind: "cover" } | { kind: "interior"; index: number };
export type SaveStatus = "saved" | "saving" | "unsaved" | "offline" | "error";

export interface PhotoAssetInput {
  id?: string;
  widthPx?: number | null;
  heightPx?: number | null;
  dpi?: number | null;
}

function toPhotoAsset(photoId: string, input?: PhotoAssetInput): Asset {
  return {
    photoId,
    originalKey: "",
    editKey: "",
    widthPx: Math.max(1, Math.round(input?.widthPx ?? 2000)),
    heightPx: Math.max(1, Math.round(input?.heightPx ?? 1500)),
    ...(input?.dpi && input.dpi > 0 ? { dpi: input.dpi } : {}),
  };
}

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
  saveRequest: number;
  mobile: boolean;
  previewLowQuality: boolean;
  adjustmentPreview: { elementIds: string[]; adjustments: Partial<PhotoAdjustments> } | null;
  cropDraft: { elementId: string; crop: Crop } | null;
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
  addPhoto(photoId: string, asset?: PhotoAssetInput): void;
  addPhotoAt(photoId: string, xMm: number, yMm: number, asset?: PhotoAssetInput): void;
  addShape(shape: ShapeElement["shape"]): void;
  addSticker(assetId: string, tint?: string | null): void;
  addStickerAt(assetId: string, xMm: number, yMm: number, tint?: string | null): void;
  addQr(url?: string): void;
  addQrAt(url: string, xMm: number, yMm: number): void;
  updateText(elementId: string, patch: { content?: string; style?: Partial<TextStyle> }): void;
  applyTextPreset(elementId: string, preset: TextStyle["textStyle"]): void;
  updatePhoto(
    elementId: string,
    patch: {
      photoId?: string | null;
      crop?: Partial<Crop>;
      adjustments?: Partial<PhotoAdjustments>;
      border?: Partial<PhotoFrameElement["border"]>;
      shadow?: boolean;
      asset?: PhotoAssetInput;
    },
  ): void;
  updateShape(elementId: string, patch: Partial<ShapeElement>): void;
  updateSticker(
    elementId: string,
    patch: Partial<Pick<StickerElement, "tint" | "opacity" | "rotation">>,
  ): void;
  updateQr(
    elementId: string,
    patch: Partial<Pick<QrCodeElement, "url" | "foreground" | "background" | "opacity">>,
  ): void;
  setOpacity(elementIds: string[], opacity: number): void;
  applyAdjustments(scope: "photo" | "page" | "all", adjustments: Partial<PhotoAdjustments>): void;
  applyCrop(scope: "photo" | "page" | "all", crop: Partial<Crop>): void;
  setAccentColors(colors: string[]): void;
  bindAccent(elementIds: string[], slot: 0 | 1 | 2 | null): void;
  nameMilestone(label: string): void;
  removeMilestone(milestoneId: string): void;
  swapPhotos(firstElementId: string, secondElementId: string): void;
  detachPhoto(photoId: string): void;
  applyTheme(theme: Theme): void;
  applyLayout(
    layout: LayoutDefinition,
    target?: CoverTarget,
    availablePhotos?: PhotoAssetInput[],
  ): void;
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
  moveSpread(toIndex: number): void;
  setBackground(background: Background): void;
  markSavedDocument(document: PhotoBookDocument): void;
  replaceDocumentFromServer(document: PhotoBookDocument): void;
  requestSave(): void;
  setSaveStatus(status: SaveStatus, message?: string | null): void;
  setNotice(notice: string | null): void;
  setMobile(mobile: boolean): void;
  setPreviewLowQuality(low: boolean): void;
  setAdjustmentPreview(
    preview: { elementIds: string[]; adjustments: Partial<PhotoAdjustments> } | null,
  ): void;
  setCropDraft(draft: { elementId: string; crop: Crop } | null): void;
}

function allElementIds(document: PhotoBookDocument | null): Set<string> {
  if (!document) return new Set();
  return new Set(
    [document.cover, ...document.spreads].flatMap((spread) =>
      spread.elements.map((element) => element.id),
    ),
  );
}

function photoFrameIds(
  document: PhotoBookDocument,
  view: EditorView,
  activePage: number,
  pageMode: boolean,
  scope: "photo" | "page" | "all",
  selectedIds: string[],
): string[] {
  const isPhoto = (element: DocumentElement) =>
    element.type === "photo-frame" && Boolean(element.photoId);
  const allFrames = [document.cover, ...document.spreads]
    .flatMap((spread) => spread.elements)
    .filter(isPhoto)
    .map((element) => element.id);
  if (scope === "photo") {
    return selectedIds.filter((id) => allFrames.includes(id));
  }
  if (scope === "all") return allFrames;

  const spread = view.kind === "cover" ? document.cover : document.spreads[view.index];
  if (!spread) return [];
  const frames = spread.elements.filter(isPhoto);
  if (!pageMode) return frames.map((element) => element.id);
  const geometry = view.kind === "cover" ? coverGeometry(document) : interiorGeometry(document);
  const rect =
    view.kind === "cover"
      ? geometry.pageRects[Math.max(0, Math.min(2, activePage))]
      : geometry.pageRects[Math.max(0, Math.min(geometry.pageRects.length - 1, activePage))];
  if (!rect) return frames.map((element) => element.id);
  return frames
    .filter((element) => {
      const centerX = element.x + element.w / 2;
      const centerY = element.y + element.h / 2;
      return (
        centerX >= rect.x &&
        centerX <= rect.x + rect.width &&
        centerY >= rect.y &&
        centerY <= rect.y + rect.height
      );
    })
    .map((element) => element.id);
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
  pageMode = false,
  activePage = 0,
): { x: number; y: number } | null {
  if (view.kind === "cover") {
    const geometry = coverGeometry(document);
    return {
      x: geometry.frontRect.x + geometry.frontRect.width / 2 - widthMm / 2,
      y: geometry.frontRect.y + geometry.frontRect.height / 2 - heightMm / 2,
    };
  }
  const spread = document.spreads[view.index];
  if (!spread) return null;
  const geometry = interiorGeometry(document);
  const hasEndPaper = spread.pages.some((page) => page.endPaper);
  if (!hasEndPaper && !pageMode) {
    return {
      x: geometry.spreadWidthMm / 2 - widthMm / 2,
      y: geometry.spreadHeightMm / 2 - heightMm / 2,
    };
  }
  if (pageMode && spread.pages[activePage]?.endPaper) return null;
  const targetPage = pageMode ? activePage : spread.pages.findIndex((page) => !page.endPaper);
  if (targetPage < 0 || spread.pages[targetPage]?.endPaper) return null;
  const page = geometry.pageRects[targetPage];
  if (!page) return null;
  return {
    x: page.x + page.width / 2 - widthMm / 2,
    y: page.y + page.height / 2 - heightMm / 2,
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
  saveRequest: 0,
  mobile: false,
  previewLowQuality: false,
  adjustmentPreview: null,
  cropDraft: null,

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
      saveRequest: 0,
      mobile: get().mobile,
    });
  },

  execute(command, label) {
    const { history } = get();
    if (!history) return false;
    try {
      history.execute(command, label);
      const document = history.document;
      set((state) => ({
        adjustmentPreview: null,
        cropDraft: null,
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
    const geometry = insertion(
      state.document,
      state.view,
      80,
      22,
      state.pageMode,
      state.activePage,
    );
    if (!geometry) {
      set({ notice: "End papers cannot be edited." });
      return;
    }
    const element = textElement({ content, ...geometry, w: 80, h: 22 });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id] });
    }
  },
  addPhoto(photoId, asset) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const geometry = insertion(
      state.document,
      state.view,
      90,
      90,
      state.pageMode,
      state.activePage,
    );
    if (!geometry) {
      set({ notice: "End papers cannot be edited." });
      return;
    }
    const element = photoElement({ photoId, ...geometry, w: 90, h: 90 });
    if (
      state.execute({
        type: "add-element",
        spreadId,
        element,
        asset: toPhotoAsset(photoId, asset),
      })
    ) {
      set({ selectedIds: [element.id] });
    }
  },
  addPhotoAt(photoId, xMm, yMm, asset) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const element = photoElement({
      photoId,
      x: xMm - 45,
      y: yMm - 45,
      w: 90,
      h: 90,
    });
    if (
      state.execute({
        type: "add-element",
        spreadId,
        element,
        asset: toPhotoAsset(photoId, asset),
      })
    ) {
      set({ selectedIds: [element.id] });
    }
  },
  addShape(shape) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const geometry = insertion(
      state.document,
      state.view,
      60,
      40,
      state.pageMode,
      state.activePage,
    );
    if (!geometry) {
      set({ notice: "End papers cannot be edited." });
      return;
    }
    const element = shapeElement(shape, { ...geometry, w: 60, h: 40 });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id] });
    }
  },
  addSticker(assetId, tint = null) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const geometry = insertion(
      state.document,
      state.view,
      40,
      40,
      state.pageMode,
      state.activePage,
    );
    if (!geometry) {
      set({ notice: "End papers cannot be edited." });
      return;
    }
    const element = stickerElement(assetId, { ...geometry, w: 40, h: 40, tint });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id] });
    }
  },
  addStickerAt(assetId, xMm, yMm, tint = null) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const element = stickerElement(assetId, {
      x: xMm - 20,
      y: yMm - 20,
      w: 40,
      h: 40,
      tint,
    });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id] });
    }
  },
  addQr(url = "https://luma.com.et") {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const geometry = insertion(
      state.document,
      state.view,
      40,
      40,
      state.pageMode,
      state.activePage,
    );
    if (!geometry) {
      set({ notice: "End papers cannot be edited." });
      return;
    }
    const element = qrCodeElement(url, { ...geometry, w: 40, h: 40 });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id] });
    }
  },
  addQrAt(url, xMm, yMm) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const element = qrCodeElement(url, { x: xMm - 20, y: yMm - 20, w: 40, h: 40 });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id] });
    }
  },
  updateText(elementId, patch) {
    get().execute({ type: "update-text", elementId, ...patch });
  },
  applyTextPreset(elementId, preset) {
    const state = get();
    const document = state.document;
    if (!document) return;
    const element = [document.cover, ...document.spreads]
      .flatMap((spread) => spread.elements)
      .find((entry) => entry.id === elementId);
    if (element?.type !== "text") return;
    const themePreset = document.theme.textStyles?.[preset];
    const isDisplay = preset === "title" || preset === "subtitle";
    const presetStyle: Partial<TextStyle> = {};
    if (themePreset) {
      for (const [key, value] of Object.entries(themePreset)) {
        if (value !== undefined) {
          (presetStyle as Record<string, unknown>)[key] = value;
        }
      }
    }
    state.execute({
      type: "update-text",
      elementId,
      style: {
        ...presetStyle,
        textStyle: preset,
        fontFamily:
          themePreset?.fontFamily ??
          (isDisplay ? document.theme.fontPairing.display : document.theme.fontPairing.body),
      },
    });
  },
  updatePhoto(elementId, patch) {
    const { asset, ...rest } = patch;
    get().execute({
      type: "update-photo",
      elementId,
      ...rest,
      ...(rest.photoId && asset ? { asset: toPhotoAsset(rest.photoId, asset) } : {}),
    });
  },
  updateShape(elementId, patch) {
    get().execute({ type: "update-shape", elementId, patch });
  },
  updateSticker(elementId, patch) {
    get().execute({ type: "update-sticker", elementId, patch });
  },
  updateQr(elementId, patch) {
    get().execute({ type: "update-qr", elementId, patch });
  },
  setOpacity(elementIds, opacity) {
    get().execute({ type: "set-element-opacity", elementIds, opacity });
  },
  applyAdjustments(scope, adjustments) {
    const state = get();
    if (!state.document) return;
    const ids = photoFrameIds(
      state.document,
      state.view,
      state.activePage,
      state.pageMode,
      scope,
      state.selectedIds,
    );
    if (ids.length === 0) {
      state.setNotice("Select a photo first.");
      return;
    }
    state.execute({ type: "set-adjustments", elementIds: ids, adjustments });
  },
  applyCrop(scope, crop) {
    const state = get();
    if (!state.document) return;
    const ids = photoFrameIds(
      state.document,
      state.view,
      state.activePage,
      state.pageMode,
      scope,
      state.selectedIds,
    );
    if (ids.length === 0) {
      state.setNotice("Select a photo first.");
      return;
    }
    state.execute({ type: "set-crop", elementIds: ids, crop });
  },
  setAccentColors(colors) {
    get().execute({ type: "set-accent-colors", accentColors: colors });
  },
  bindAccent(elementIds, slot) {
    get().execute({ type: "set-element-accent", elementIds, slot });
  },
  nameMilestone(label) {
    const { history } = get();
    if (!history) return;
    try {
      history.nameMilestone(label);
      const document = history.document;
      set({ document, historyItems: history.items(), saveStatus: "unsaved", notice: null });
    } catch (cause) {
      set({ notice: cause instanceof Error ? cause.message : "Could not name the milestone." });
    }
  },
  removeMilestone(milestoneId) {
    const { history } = get();
    if (!history) return;
    history.removeMilestone(milestoneId);
    set({
      document: history.document,
      historyItems: history.items(),
      saveStatus: "unsaved",
      notice: null,
    });
  },
  swapPhotos(firstElementId, secondElementId) {
    get().execute({ type: "swap-photo-ids", firstElementId, secondElementId });
  },
  detachPhoto(photoId) {
    get().execute({ type: "detach-photo", photoId });
  },
  applyTheme(theme) {
    get().execute({ type: "apply-theme", theme });
  },
  applyLayout(layout, target, availablePhotos = []) {
    const state = get();
    if (!state.document) return;
    const spread = currentSpread(state);
    if (!spread) return;
    const existingPhotos = spread.elements
      .filter((element) => element.type === "photo-frame" && element.photoId)
      .sort((left, right) => left.z - right.z)
      .map((element) => (element.type === "photo-frame" ? element.photoId : null))
      .filter((photoId): photoId is string => Boolean(photoId));
    const photoIds =
      existingPhotos.length > 0 ? existingPhotos : availablePhotos.map((photo) => photo.id ?? "");
    const assets = Object.fromEntries(
      availablePhotos
        .filter((photo): photo is PhotoAssetInput & { id: string } => Boolean(photo.id))
        .map((photo) => [photo.id, toPhotoAsset(photo.id, photo)]),
    );
    let pageRect: { x: number; y: number; width: number; height: number } | null = null;
    let removeElementIds: string[] = [];

    if (state.view.kind === "cover") {
      if (layout.kind !== "cover") {
        set({ notice: "Choose a cover layout while the cover is open." });
        return;
      }
      const geometry = coverGeometry(state.document);
      const chosen = target ?? layout.target ?? "front";
      pageRect = chosen === "back" ? geometry.backRect : geometry.frontRect;
    } else if (layout.kind === "cover") {
      set({ notice: "Open the cover to apply a cover layout." });
      return;
    } else {
      const geometry = interiorGeometry(state.document);
      if (layout.kind === "spread") {
        if (spread.pages.some((page) => page.endPaper)) {
          set({ notice: "Spread layouts cannot cross a non-editable end paper." });
          return;
        }
        pageRect = {
          x: 0,
          y: 0,
          width: geometry.spreadWidthMm,
          height: geometry.spreadHeightMm,
        };
      } else {
        if (spread.pages[state.activePage]?.endPaper) {
          set({ notice: "End papers cannot be edited." });
          return;
        }
        pageRect =
          geometry.pageRects[Math.min(state.activePage, geometry.pageRects.length - 1)] ?? null;
      }
    }

    if (!pageRect) return;
    removeElementIds = spread.elements
      .filter((element) => {
        if (element.type !== "photo-frame") return false;
        const centerX = element.x + element.w / 2;
        const centerY = element.y + element.h / 2;
        return (
          centerX >= pageRect.x &&
          centerX <= pageRect.x + pageRect.width &&
          centerY >= pageRect.y &&
          centerY <= pageRect.y + pageRect.height
        );
      })
      .map((element) => element.id);

    const elements = layout.frames.map((frame, index) =>
      photoElement({
        photoId: photoIds[index] ?? null,
        x: pageRect.x + frame.x * pageRect.width,
        y: pageRect.y + frame.y * pageRect.height,
        w: Math.max(8, frame.w * pageRect.width),
        h: Math.max(8, frame.h * pageRect.height),
      }),
    );
    if (
      state.execute({
        type: "replace-photo-frames",
        spreadId: spread.id,
        removeElementIds,
        elements,
        layoutId: layout.id,
        assets,
      })
    ) {
      set({ selectedIds: [] });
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
    const binding = getBinding(state.document.product.binding);
    if (state.document.product.pageCount + pagesPerSpread(state.document) > binding.maxPages) {
      set({ notice: `This book is already at the ${binding.maxPages}-page limit.` });
      return;
    }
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
    const binding = getBinding(state.document.product.binding);
    if (state.document.product.pageCount + spread.pages.length > binding.maxPages) {
      set({ notice: `This book is already at the ${binding.maxPages}-page limit.` });
      return;
    }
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
    const binding = getBinding(state.document.product.binding);
    if (state.document.product.pageCount - spread.pages.length < binding.minPages) {
      set({ notice: `Keep at least ${binding.minPages} pages in this binding.` });
      return;
    }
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
  moveSpread(toIndex) {
    const state = get();
    if (!state.document || state.view.kind !== "interior") return;
    const spread = state.document.spreads[state.view.index];
    if (!spread) return;
    const target = Math.max(0, Math.min(state.document.spreads.length - 1, toIndex));
    if (target === state.view.index) return;
    if (state.execute({ type: "move-spread", spreadId: spread.id, toIndex: target })) {
      set({ view: { kind: "interior", index: target }, activePage: 0, selectedIds: [] });
    }
  },
  setBackground(background) {
    const state = get();
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    state.execute({ type: "set-spread-background", spreadId, background });
  },
  markSavedDocument(document) {
    const state = get();
    if (!state.history) return;
    state.history.markSavedDocument(document);
    set({
      document,
      historyItems: state.history.items(),
      saveStatus: "saved",
      saveMessage: null,
    });
  },
  replaceDocumentFromServer(document) {
    const state = get();
    if (state.history) {
      state.history.replace(document, true);
    } else {
      set({ history: new DocumentHistory(document) });
    }
    const history = get().history;
    set({
      document,
      historyItems: history?.items() ?? [],
      selectedIds: [],
      view: { kind: "interior", index: 0 },
      activePage: 0,
      saveStatus: "saved",
      saveMessage: null,
    });
  },
  requestSave() {
    set((state) => ({ saveRequest: state.saveRequest + 1 }));
  },
  setSaveStatus(status, message = null) {
    set({ saveStatus: status, saveMessage: message });
  },
  setNotice(notice) {
    set({ notice });
  },
  setMobile(mobile) {
    set({ mobile });
  },
  setPreviewLowQuality(low) {
    set({ previewLowQuality: low });
  },
  setAdjustmentPreview(preview) {
    set({ adjustmentPreview: preview });
  },
  setCropDraft(draft) {
    set({ cropDraft: draft });
  },
}));

export { currentSpread };
