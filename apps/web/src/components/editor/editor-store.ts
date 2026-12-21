"use client";

import {
  DocumentHistory,
  blankSpreadFor,
  createId,
  coverGeometry,
  interiorGeometry,
  mmToPoints,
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
  type ResizeConstraints,
  type ShapeElement,
  type Spread,
  type StickerElement,
  type TextElement,
  type TextStyle,
  type Theme,
  type ZDirection,
} from "@photobook/document";
import type { CoverTarget, LayoutDefinition } from "@photobook/layout";
import { getBinding } from "@photobook/projects";
import { create } from "zustand";

import { containsEthiopic, isEthiopicFont, recommendedEthiopicFont } from "./editor-fonts";
import {
  elementPageIndex,
  pageTargetForMode,
  resolvePageTarget,
  type PageTarget,
} from "./editor-page-target";

export type EditorPanel =
  "images" | "templates" | "layouts" | "backgrounds" | "stickers" | "adjust";
export type EditorView = { kind: "cover" } | { kind: "interior"; index: number };
export type SaveStatus = "saved" | "saving" | "unsaved" | "offline" | "error";
export type LayoutTarget = PageTarget | CoverTarget | "all";

export interface SizeChangeFlaggedPage {
  pageKey: string;
  label: string;
  spreadId: string | null;
  pageIndex?: number;
}

export interface SizeChangeReviewState {
  summary: string;
  fromSize: string;
  toSize: string;
  fromLabel: string;
  toLabel: string;
  mode: "template-variant" | "geometric";
  tier: string | null;
  flaggedPages: SizeChangeFlaggedPage[];
  flaggedPageKeys: string[];
}

export interface PhotoAssetInput {
  id?: string;
  widthPx?: number | null;
  heightPx?: number | null;
  dpi?: number | null;
  templateAssetId?: string | null;
}

function toPhotoAsset(photoId: string, input?: PhotoAssetInput): Asset {
  return {
    photoId,
    originalKey: "",
    editKey: "",
    widthPx: Math.max(1, Math.round(input?.widthPx ?? 2000)),
    heightPx: Math.max(1, Math.round(input?.heightPx ?? 1500)),
    ...(input?.dpi && input.dpi > 0 ? { dpi: input.dpi } : {}),
    ...(input?.templateAssetId ? { templateAssetId: input.templateAssetId } : {}),
  };
}

interface EditorStore {
  projectId: string | null;
  /** Project/template title used by quick actions such as Spine text. */
  title: string | null;
  document: PhotoBookDocument | null;
  history: DocumentHistory | null;
  historyItems: HistoryItem[];
  view: EditorView;
  pageMode: boolean;
  activePage: number;
  lastClickedPage: number | null;
  editingTextId: string | null;
  textEditCaret: { clientX: number; clientY: number } | null;
  zoom: number;
  panTool: boolean;
  panReset: number;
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
  preflightOpen: boolean;
  sizeDialogOpen: boolean;
  sizeChangeReview: SizeChangeReviewState | null;
  initialize(projectId: string, document: PhotoBookDocument, title?: string | null): void;
  execute(command: DocumentCommand, label?: string): boolean;
  replaceDocument(document: PhotoBookDocument, label: string): boolean;
  undo(): void;
  redo(): void;
  jumpToHistory(index: number): void;
  setHistoryOpen(open: boolean): void;
  setPanel(panel: EditorPanel): void;
  setView(view: EditorView): void;
  setPageMode(enabled: boolean): void;
  setActivePage(page: number): void;
  focusPage(page: number): void;
  beginTextEditing(elementId: string, caret?: { clientX: number; clientY: number } | null): void;
  finishTextEditing(): void;
  goNext(): void;
  goPrevious(): void;
  setZoom(zoom: number): void;
  setPanTool(enabled: boolean): void;
  togglePanTool(): void;
  resetPan(): void;
  fitToScreen(): void;
  toggleGuides(): void;
  select(elementId: string, additive?: boolean): void;
  setSelection(ids: string[]): void;
  clearSelection(): void;
  addText(content?: string): void;
  addPhoto(photoId: string, asset?: PhotoAssetInput): void;
  addPhotoAt(photoId: string, xMm: number, yMm: number, asset?: PhotoAssetInput): void;
  showFullPhoto(elementId: string): void;
  addSpineText(content?: string): boolean;
  setTextReadingDirection(
    elementId: string,
    direction: "horizontal" | "top-to-bottom" | "bottom-to-top",
  ): void;
  placeSampleInSelectedSlot(assetId: string, asset?: PhotoAssetInput): boolean;
  addShape(shape: ShapeElement["shape"]): void;
  addSticker(assetId: string, tint?: string | null): void;
  addStickerAt(assetId: string, xMm: number, yMm: number, tint?: string | null): void;
  addQr(url?: string): void;
  addQrAt(url: string, xMm: number, yMm: number): void;
  updateText(
    elementId: string,
    patch: { content?: string; style?: Partial<TextStyle>; h?: number },
  ): void;
  applyTextPreset(elementId: string, preset: TextStyle["textStyle"]): void;
  applyTextStyleToAll(elementId: string): void;
  resizeSelectedText(dwMm: number, dhMm: number): void;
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
  setElementResizeConstraints(
    elementIds: string[],
    constraints: Partial<ResizeConstraints> | null,
  ): void;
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
    target?: LayoutTarget,
    availablePhotos?: PhotoAssetInput[],
  ): boolean;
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
  setBackground(background: Background, target?: "whole" | "back" | "spine" | "front"): void;
  markSavedDocument(document: PhotoBookDocument): void;
  markSavedBase(document: PhotoBookDocument): void;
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
  setPreflightOpen(open: boolean): void;
  setSizeDialogOpen(open: boolean): void;
  setSizeChangeReview(review: SizeChangeReviewState | null): void;
}

function allElementIds(document: PhotoBookDocument | null): Set<string> {
  if (!document) return new Set();
  return new Set(
    [document.cover, ...document.spreads].flatMap((spread) =>
      spread.elements.map((element) => element.id),
    ),
  );
}

function targetRects(
  document: PhotoBookDocument,
  target: PageTarget,
): Array<{ x: number; y: number; width: number; height: number }> {
  if (target.kind === "cover") {
    const geometry = coverGeometry(document);
    return target.sides.map((side) =>
      side === "back"
        ? geometry.backRect
        : side === "spine"
          ? geometry.spineRect
          : geometry.frontRect,
    );
  }
  const geometry = interiorGeometry(document);
  return target.pages
    .map((page) => geometry.pageRects[page])
    .filter((rect): rect is { x: number; y: number; width: number; height: number } =>
      Boolean(rect),
    );
}

function rectContainsElement(
  rect: { x: number; y: number; width: number; height: number },
  element: DocumentElement,
): boolean {
  const centerX = element.x + element.w / 2;
  const centerY = element.y + element.h / 2;
  return (
    centerX >= rect.x &&
    centerX <= rect.x + rect.width &&
    centerY >= rect.y &&
    centerY <= rect.y + rect.height
  );
}

function photoFrameIds(
  document: PhotoBookDocument,
  view: EditorView,
  activePage: number,
  pageMode: boolean,
  lastClickedPage: number | null,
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
  const target = resolvePageTarget({
    document,
    view,
    pageMode,
    activePage,
    lastClickedPage,
    selectedIds,
  });
  const rects = targetRects(document, target);
  if (rects.length === 0) return [];
  return spread.elements
    .filter(
      (element) => isPhoto(element) && rects.some((rect) => rectContainsElement(rect, element)),
    )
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
  lastClickedPage: number | null = null,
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
  const requestedPage =
    pageMode || lastClickedPage !== null ? (pageMode ? activePage : lastClickedPage) : null;
  if (requestedPage !== null && spread.pages[requestedPage]?.endPaper) return null;
  const targetPage =
    requestedPage !== null ? requestedPage : spread.pages.findIndex((page) => !page.endPaper);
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

/**
 * Fit a photo at its natural aspect ratio inside the target page or spread.
 * Insertions use at most 60% of each axis and never exceed the page.
 */
function fittedPhotoSize(
  document: PhotoBookDocument,
  view: EditorView,
  asset: Asset | undefined,
  pageMode: boolean,
  activePage: number,
  lastClickedPage: number | null,
): { w: number; h: number } {
  const aspect =
    asset && asset.heightPx > 0 ? Math.max(0.05, asset.widthPx / asset.heightPx) : 4 / 3;
  let maxW: number;
  let maxH: number;
  if (view.kind === "cover") {
    const geometry = coverGeometry(document);
    maxW = geometry.frontRect.width * 0.6;
    maxH = geometry.frontRect.height * 0.6;
  } else {
    const spread = document.spreads[view.index];
    const geometry = interiorGeometry(document);
    if (!spread?.pages.some((page) => page.endPaper) && !pageMode) {
      maxW = geometry.spreadWidthMm * 0.6;
      maxH = geometry.spreadHeightMm * 0.6;
    } else {
      const requested = pageMode ? activePage : (lastClickedPage ?? 0);
      const page =
        geometry.pageRects[Math.max(0, Math.min(geometry.pageRects.length - 1, requested))];
      maxW = (page?.width ?? geometry.pageWidthMm) * 0.6;
      maxH = (page?.height ?? geometry.pageHeightMm) * 0.6;
    }
  }
  if (aspect >= 1) {
    const w = Math.min(maxW, maxH * aspect);
    return { w, h: w / aspect };
  }
  const h = Math.min(maxH, maxW / aspect);
  return { w: h * aspect, h };
}

export const useEditorStore = create<EditorStore>((set, get) => ({
  projectId: null,
  title: null,
  document: null,
  history: null,
  historyItems: [],
  view: { kind: "interior", index: 0 },
  pageMode: false,
  activePage: 0,
  lastClickedPage: null,
  editingTextId: null,
  textEditCaret: null,
  zoom: 1,
  panTool: false,
  panReset: 0,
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
  preflightOpen: false,
  sizeDialogOpen: false,
  sizeChangeReview: null,

  initialize(projectId, document, title = null) {
    set({
      projectId,
      title,
      document,
      history: new DocumentHistory(document),
      historyItems: [],
      view: { kind: "interior", index: 0 },
      pageMode: false,
      activePage: 0,
      lastClickedPage: null,
      editingTextId: null,
      textEditCaret: null,
      zoom: 1,
      panTool: false,
      panReset: 0,
      selectedIds: [],
      clipboard: [],
      saveStatus: "saved",
      saveMessage: null,
      notice: null,
      saveRequest: 0,
      preflightOpen: false,
      sizeDialogOpen: false,
      sizeChangeReview: null,
      adjustmentPreview: null,
      cropDraft: null,
      mobile: get().mobile,
    });
  },
  setPreflightOpen(open) {
    set({ preflightOpen: open });
  },
  setSizeDialogOpen(open) {
    set({ sizeDialogOpen: open });
  },
  setSizeChangeReview(review) {
    set({ sizeChangeReview: review });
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

  replaceDocument(document, label) {
    const { history } = get();
    if (!history) return false;
    try {
      history.replaceDocument(document, label);
      const next = history.document;
      set((state) => ({
        document: next,
        historyItems: history.items(),
        selectedIds: selectionAfter(next, state.selectedIds),
        view: clampView(next, state.view),
        saveStatus: "unsaved",
        notice: null,
      }));
      return true;
    } catch (cause) {
      set({ notice: cause instanceof Error ? cause.message : "That fill could not be applied." });
      return false;
    }
  },

  undo() {
    const { history } = get();
    if (!history || !history.undo()) return;
    const document = history.document;
    set((state) => ({
      document,
      cropDraft: null,
      adjustmentPreview: null,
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
      cropDraft: null,
      adjustmentPreview: null,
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
      cropDraft: null,
      adjustmentPreview: null,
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
      lastClickedPage: null,
      editingTextId: null,
      textEditCaret: null,
    }));
  },
  setPageMode(enabled) {
    set({ pageMode: enabled, activePage: 0, lastClickedPage: null, selectedIds: [] });
  },
  setActivePage(page) {
    const state = get();
    const spread = currentSpread(state);
    const max = Math.max(0, (spread?.pages.length ?? 1) - 1);
    const next = Math.max(0, Math.min(max, page));
    set({ activePage: next, lastClickedPage: next, selectedIds: [] });
  },
  focusPage(page) {
    const state = get();
    const spread = currentSpread(state);
    const max = Math.max(0, (spread?.pages.length ?? 1) - 1);
    const next = Math.max(0, Math.min(max, page));
    set({ activePage: next, lastClickedPage: next });
  },
  beginTextEditing(elementId, caret = null) {
    set({ selectedIds: [elementId], editingTextId: elementId, textEditCaret: caret });
  },
  finishTextEditing() {
    set({ editingTextId: null, textEditCaret: null });
  },
  goNext() {
    const state = get();
    if (!state.document) return;
    if (state.view.kind === "cover") {
      set({
        view: { kind: "interior", index: 0 },
        activePage: 0,
        lastClickedPage: null,
        selectedIds: [],
      });
      return;
    }
    const spread = state.document.spreads[state.view.index];
    if (state.pageMode && spread && state.activePage < spread.pages.length - 1) {
      set({
        activePage: state.activePage + 1,
        lastClickedPage: state.activePage + 1,
        selectedIds: [],
      });
      return;
    }
    if (state.view.index < state.document.spreads.length - 1) {
      set({
        view: { kind: "interior", index: state.view.index + 1 },
        activePage: 0,
        lastClickedPage: null,
        selectedIds: [],
      });
    }
  },
  goPrevious() {
    const state = get();
    if (!state.document) return;
    if (state.view.kind === "cover") return;
    if (state.pageMode && state.activePage > 0) {
      set({
        activePage: state.activePage - 1,
        lastClickedPage: state.activePage - 1,
        selectedIds: [],
      });
      return;
    }
    if (state.view.index > 0) {
      const previous = state.document.spreads[state.view.index - 1];
      set({
        view: { kind: "interior", index: state.view.index - 1 },
        activePage: state.pageMode ? Math.max(0, (previous?.pages.length ?? 1) - 1) : 0,
        lastClickedPage: null,
        selectedIds: [],
      });
      return;
    }
    set({
      view: { kind: "cover" },
      activePage: 0,
      lastClickedPage: null,
      selectedIds: [],
    });
  },
  setZoom(zoom) {
    set({ zoom: Math.max(0.25, Math.min(3, zoom)) });
  },
  setPanTool(enabled) {
    set({ panTool: enabled });
  },
  togglePanTool() {
    set((state) => {
      const next = !state.panTool;
      return next
        ? {
            panTool: true,
            selectedIds: [],
            editingTextId: null,
            textEditCaret: null,
          }
        : { panTool: false };
    });
  },
  resetPan() {
    set((state) => ({ panReset: state.panReset + 1 }));
  },
  fitToScreen() {
    set((state) => ({ zoom: 1, panReset: state.panReset + 1 }));
  },
  toggleGuides() {
    set((state) => ({ guidesVisible: !state.guidesVisible }));
  },

  select(elementId, additive = false) {
    set((state) => {
      const spread = currentSpread(state);
      const element = spread?.elements.find((entry) => entry.id === elementId);
      const page =
        state.document && element && state.view
          ? elementPageIndex(state.document, state.view, element)
          : null;
      const pageState = page === null ? {} : { activePage: page, lastClickedPage: page };
      if (!additive) return { selectedIds: [elementId], panTool: false, ...pageState };
      return state.selectedIds.includes(elementId)
        ? { selectedIds: state.selectedIds.filter((id) => id !== elementId), panTool: false }
        : { selectedIds: [...state.selectedIds, elementId], panTool: false, ...pageState };
    });
  },
  setSelection(ids) {
    set({ selectedIds: ids });
  },
  clearSelection() {
    set({ selectedIds: [] });
  },

  addText(content = "") {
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
      state.lastClickedPage,
    );
    if (!geometry) {
      set({ notice: "End papers cannot be edited." });
      return false;
    }
    const element = textElement({
      content,
      ...geometry,
      w: 80,
      h: 22,
      ...(containsEthiopic(content)
        ? { style: { fontFallbackFamily: recommendedEthiopicFont } }
        : {}),
    });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({
        selectedIds: [element.id],
        editingTextId: element.id,
        textEditCaret: null,
        panTool: false,
      });
    }
  },
  addPhoto(photoId, asset) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const photoAsset = toPhotoAsset(photoId, asset);
    const size = fittedPhotoSize(
      state.document,
      state.view,
      photoAsset,
      state.pageMode,
      state.activePage,
      state.lastClickedPage,
    );
    const geometry = insertion(
      state.document,
      state.view,
      size.w,
      size.h,
      state.pageMode,
      state.activePage,
      state.lastClickedPage,
    );
    if (!geometry) {
      set({ notice: "End papers cannot be edited." });
      return false;
    }
    const element = photoElement({ photoId, ...geometry, ...size });
    if (
      state.execute({
        type: "add-element",
        spreadId,
        element,
        asset: photoAsset,
      })
    ) {
      set({ selectedIds: [element.id], panTool: false });
    }
  },
  addPhotoAt(photoId, xMm, yMm, asset) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const photoAsset = toPhotoAsset(photoId, asset);
    const size = fittedPhotoSize(
      state.document,
      state.view,
      photoAsset,
      state.pageMode,
      state.activePage,
      state.lastClickedPage,
    );
    const element = photoElement({
      photoId,
      x: xMm - size.w / 2,
      y: yMm - size.h / 2,
      ...size,
    });
    if (
      state.execute({
        type: "add-element",
        spreadId,
        element,
        asset: photoAsset,
      })
    ) {
      set({ selectedIds: [element.id], panTool: false });
    }
  },
  showFullPhoto(elementId) {
    get().execute({ type: "show-full-photo", elementId });
  },
  addSpineText(content) {
    const state = get();
    if (!state.document || state.view.kind !== "cover") return false;
    const geometry = coverGeometry(state.document);
    if (state.document.product.binding === "wireo" || geometry.spineRect.width <= 0) {
      set({ notice: "This binding has no spine to print on." });
      return false;
    }
    const title = (content ?? state.title ?? "Your title").trim() || "Your title";
    const thickness = Math.max(
      4,
      Math.min(geometry.spineRect.width - 1, Math.max(5, geometry.spineRect.width * 0.55)),
    );
    const length = Math.max(24, geometry.spineRect.height - geometry.safeMm * 2 - 8);
    const centerX = geometry.spineRect.x + geometry.spineRect.width / 2;
    const centerY = geometry.spineRect.y + geometry.spineRect.height / 2;
    const rotation = 90;
    const element = textElement({
      content: title,
      x: centerX + thickness / 2,
      y: centerY - length / 2,
      w: length,
      h: thickness,
      rotation,
      style: {
        fontSizePt: Math.max(
          8,
          Math.min(24, mmToPoints(Math.max(4, geometry.spineRect.width * 0.4))),
        ),
        align: "center",
        verticalAlign: "middle",
        weight: 600,
        textStyle: "title",
      },
    });
    if (state.execute({ type: "add-element", spreadId: state.document.cover.id, element })) {
      set({ selectedIds: [element.id], panTool: false });
      return true;
    }
    return false;
  },
  setTextReadingDirection(elementId, direction) {
    get().execute({ type: "set-text-reading-direction", elementId, direction });
  },
  placeSampleInSelectedSlot(assetId, asset) {
    const state = get();
    if (!state.document || state.selectedIds.length !== 1) return false;
    const elementId = state.selectedIds[0];
    if (!elementId) return false;
    const element = [state.document.cover, ...state.document.spreads]
      .flatMap((spread) => spread.elements)
      .find((entry) => entry.id === elementId);
    if (!element || element.type !== "photo-frame" || element.templateSlot !== "photo") {
      return false;
    }
    return state.execute({
      type: "place-slot-sample",
      elementId,
      assetId,
      asset: toPhotoAsset(assetId, asset),
    });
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
      state.lastClickedPage,
    );
    if (!geometry) {
      set({ notice: "End papers cannot be edited." });
      return false;
    }
    const element = shapeElement(shape, { ...geometry, w: 60, h: 40 });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id], panTool: false });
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
      state.lastClickedPage,
    );
    if (!geometry) {
      set({ notice: "End papers cannot be edited." });
      return false;
    }
    const element = stickerElement(assetId, { ...geometry, w: 40, h: 40, tint });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id], panTool: false });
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
      set({ selectedIds: [element.id], panTool: false });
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
      state.lastClickedPage,
    );
    if (!geometry) {
      set({ notice: "End papers cannot be edited." });
      return false;
    }
    const element = qrCodeElement(url, { ...geometry, w: 40, h: 40 });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id], panTool: false });
    }
  },
  addQrAt(url, xMm, yMm) {
    const state = get();
    if (!state.document) return;
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    const element = qrCodeElement(url, { x: xMm - 20, y: yMm - 20, w: 40, h: 40 });
    if (state.execute({ type: "add-element", spreadId, element })) {
      set({ selectedIds: [element.id], panTool: false });
    }
  },
  updateText(elementId, patch) {
    const state = get();
    const document = state.document;
    const element = document
      ? [document.cover, ...document.spreads]
          .flatMap((spread) => spread.elements)
          .find((entry) => entry.id === elementId)
      : undefined;
    if (
      element?.type === "text" &&
      patch.content !== undefined &&
      containsEthiopic(patch.content) &&
      !isEthiopicFont(element.style.fontFamily)
    ) {
      patch = {
        ...patch,
        style: {
          fontFallbackFamily: recommendedEthiopicFont,
          ...patch.style,
        },
      };
    }
    state.execute({ type: "update-text", elementId, ...patch });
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
  applyTextStyleToAll(elementId) {
    const state = get();
    const document = state.document;
    if (!document) return;
    const elements = [document.cover, ...document.spreads].flatMap((spread) => spread.elements);
    const source = elements.find((entry) => entry.id === elementId);
    if (source?.type !== "text") return;
    const targetIds = elements
      .filter((entry): entry is TextElement => entry.type === "text")
      .map((entry) => entry.id);
    state.execute({
      type: "update-text-style",
      elementIds: targetIds,
      style: structuredClone(source.style),
    });
  },
  resizeSelectedText(dwMm, dhMm) {
    const state = get();
    const document = state.document;
    if (!document) return;
    const elements = [document.cover, ...document.spreads].flatMap((spread) => spread.elements);
    const selected = elements.filter(
      (entry): entry is TextElement =>
        entry.type === "text" && state.selectedIds.includes(entry.id) && !entry.locked,
    );
    if (selected.length === 0) return;
    state.execute({
      type: "set-elements-rect",
      elements: selected.map((element) => ({
        elementId: element.id,
        x: element.x,
        y: element.y,
        w: Math.max(4, element.w + dwMm),
        h: Math.max(4, element.h + dhMm),
        rotation: element.rotation,
      })),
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
  setElementResizeConstraints(elementIds, constraints) {
    const state = get();
    if (!state.document || elementIds.length === 0) return;
    state.execute({ type: "set-element-resize-constraints", elementIds, constraints });
  },

  applyAdjustments(scope, adjustments) {
    const state = get();
    if (!state.document) return;
    const ids = photoFrameIds(
      state.document,
      state.view,
      state.activePage,
      state.pageMode,
      state.lastClickedPage,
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
      state.lastClickedPage,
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
    if (!state.document) return false;
    const spread = currentSpread(state);
    if (!spread) return false;
    const targetInput = {
      document: state.document,
      view: state.view,
      pageMode: state.pageMode,
      activePage: state.activePage,
      lastClickedPage: state.lastClickedPage,
      selectedIds: state.selectedIds,
    };
    const resolved = resolvePageTarget(targetInput);

    let applyTarget: PageTarget;
    if (target && typeof target === "object" && "kind" in target) {
      applyTarget = target;
    } else {
      const preferred =
        target === "front" || target === "back" || target === "spine" || target === "whole"
          ? target
          : target === "all"
            ? "both"
            : layout.kind === "spread"
              ? "both"
              : resolved.mode;
      applyTarget = pageTargetForMode(targetInput, preferred);
    }

    if (state.view.kind === "cover" && layout.kind !== "cover") {
      set({ notice: "Choose a cover layout while the cover is open." });
      return false;
    }
    if (state.view.kind !== "cover" && layout.kind === "cover") {
      set({ notice: "Open the cover to apply a cover layout." });
      return false;
    }
    if (state.view.kind !== "cover" && layout.kind === "spread") {
      if (spread.pages.some((page) => page.endPaper)) {
        set({ notice: "Spread layouts cannot cross a non-editable end paper." });
        return false;
      }
      applyTarget = pageTargetForMode(targetInput, "both");
    }
    if (
      applyTarget.kind === "interior" &&
      applyTarget.pages.some((page) => spread.pages[page]?.endPaper)
    ) {
      set({ notice: "End papers cannot be edited." });
      return false;
    }

    const assets = Object.fromEntries(
      availablePhotos
        .filter((photo): photo is PhotoAssetInput & { id: string } => Boolean(photo.id))
        .map((photo) => [photo.id, toPhotoAsset(photo.id, photo)]),
    );
    const fallbackPhotos = availablePhotos
      .map((photo) => photo.id ?? "")
      .filter((photoId): photoId is string => Boolean(photoId));

    const regions: Array<{
      rect: { x: number; y: number; width: number; height: number };
      photos: string[];
    }> = [];
    if (applyTarget.kind === "cover") {
      const geometry = coverGeometry(state.document);
      const rects = applyTarget.sides.map((side) =>
        side === "back"
          ? geometry.backRect
          : side === "spine"
            ? geometry.spineRect
            : geometry.frontRect,
      );
      if (applyTarget.mode === "whole") {
        const left = Math.min(...rects.map((rect) => rect.x));
        const top = Math.min(...rects.map((rect) => rect.y));
        const right = Math.max(...rects.map((rect) => rect.x + rect.width));
        const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
        regions.push({
          rect: { x: left, y: top, width: right - left, height: bottom - top },
          photos: [],
        });
      } else {
        for (const rect of rects) {
          if (rect.width > 0) regions.push({ rect, photos: [] });
        }
      }
    } else {
      const geometry = interiorGeometry(state.document);
      if (layout.kind === "spread") {
        const rects = applyTarget.pages
          .map((page) => geometry.pageRects[page])
          .filter((rect): rect is NonNullable<typeof rect> => Boolean(rect));
        if (rects.length > 0) {
          const left = Math.min(...rects.map((rect) => rect.x));
          const top = Math.min(...rects.map((rect) => rect.y));
          const right = Math.max(...rects.map((rect) => rect.x + rect.width));
          const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
          regions.push({
            rect: { x: left, y: top, width: right - left, height: bottom - top },
            photos: [],
          });
        }
      } else {
        for (const page of applyTarget.pages) {
          const rect = geometry.pageRects[page];
          if (rect) regions.push({ rect, photos: [] });
        }
      }
    }
    if (regions.length === 0) return false;

    const removeElementIds: string[] = [];
    for (const region of regions) {
      region.photos = spread.elements
        .filter(
          (element) =>
            element.type === "photo-frame" &&
            Boolean(element.photoId) &&
            rectContainsElement(region.rect, element),
        )
        .sort((left, right) => left.z - right.z)
        .map((element) => (element.type === "photo-frame" ? element.photoId : null))
        .filter((photoId): photoId is string => Boolean(photoId));
    }
    removeElementIds.push(
      ...spread.elements
        .filter(
          (element) =>
            element.type === "photo-frame" &&
            regions.some((region) => rectContainsElement(region.rect, element)),
        )
        .map((element) => element.id),
    );

    let fallbackIndex = 0;
    const elements: DocumentElement[] = regions.flatMap((region) => {
      const photos =
        region.photos.length > 0
          ? region.photos
          : fallbackPhotos.slice(fallbackIndex, fallbackIndex + layout.frames.length);
      fallbackIndex += photos.length;
      return layout.frames.map((frame, index) =>
        photoElement({
          photoId: photos[index] ?? null,
          x: region.rect.x + frame.x * region.rect.width,
          y: region.rect.y + frame.y * region.rect.height,
          w: Math.max(8, frame.w * region.rect.width),
          h: Math.max(8, frame.h * region.rect.height),
        }),
      );
    });
    if (layout.textSlots?.length && regions.length > 0) {
      const left = Math.min(...regions.map((region) => region.rect.x));
      const top = Math.min(...regions.map((region) => region.rect.y));
      const right = Math.max(...regions.map((region) => region.rect.x + region.rect.width));
      const bottom = Math.max(...regions.map((region) => region.rect.y + region.rect.height));
      const rect = { x: left, y: top, width: right - left, height: bottom - top };
      for (const slot of layout.textSlots) {
        elements.push(
          textElement({
            content: slot.content,
            x: rect.x + slot.x * rect.width,
            y: rect.y + slot.y * rect.height,
            w: Math.max(8, slot.w * rect.width),
            h: Math.max(8, slot.h * rect.height),
            style: {
              ...(slot.style?.fontSizePt ? { fontSizePt: slot.style.fontSizePt } : {}),
              ...(slot.style?.weight ? { weight: slot.style.weight } : {}),
              ...(slot.style?.color ? { color: slot.style.color } : {}),
              ...(slot.style?.align ? { align: slot.style.align } : {}),
              ...(slot.style?.verticalAlign ? { verticalAlign: slot.style.verticalAlign } : {}),
              ...(slot.style?.shadow !== undefined ? { shadow: slot.style.shadow } : {}),
            },
          }),
        );
      }
    }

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
      return true;
    }
    return false;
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
    const elements = state.document
      ? [state.document.cover, ...state.document.spreads].flatMap((spread) => spread.elements)
      : [];
    const removable = state.selectedIds.filter((id) => {
      const element = elements.find((entry) => entry.id === id);
      return element ? !element.locked : false;
    });
    if (removable.length === 0) {
      set({ notice: "Locked template elements cannot be deleted." });
      return;
    }
    if (state.execute({ type: "remove-elements", elementIds: removable })) {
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
  setBackground(background, target = "whole") {
    const state = get();
    const spreadId = currentSpreadId(state);
    if (!spreadId) return;
    state.execute({ type: "set-spread-background", spreadId, background, target });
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
  markSavedBase(document) {
    const state = get();
    if (!state.history) return;
    state.history.markSavedBase(document);
    set({
      historyItems: state.history.items(),
      saveStatus: "unsaved",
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
