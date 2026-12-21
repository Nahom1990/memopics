"use client";

import type Konva from "konva";
import KonvaRuntime from "konva";
import type { KonvaEventObject } from "konva/lib/Node";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type RefObject,
} from "react";
import { Group, Layer, Line, Rect, Stage, Text as KonvaText, Transformer } from "react-konva";

import {
  CROP_ZOOM_MAX,
  CROP_ZOOM_MIN,
  coverGeometry,
  coverGuides,
  frameImageGeometry,
  interiorGeometry,
  interiorGuides,
  resolveAccent,
  setCropZoom,
  type Crop,
  type DocumentElement,
  type PhotoFrameElement,
  type TextElement,
} from "@photobook/document";
import type { ProjectDetail, ProjectPhoto } from "@/lib/project-client";

import { useCopy } from "@/components/client-copy";

import { clampPan, panBounds, zoomPanAnchor } from "./canvas-pan";
import { SpreadScene, pointerShift, sceneElementBoxes, type SceneTextOverride } from "./book-scene";
import { pageIndexForPoint } from "./editor-page-target";
import { useEditorStore } from "./editor-store";
import { TextTransformOverlay } from "./editor-text-overlay";
import { TextToolbar } from "./editor-text-toolbar";
import { EditorTextEditor } from "./editor-text-editor";
import { elementSnapLines, pageSnapLines, snapRect, type SnapTargetLine } from "./snapping";

type PointerEvent = KonvaEventObject<Event>;
type CanvasDragEvent = KonvaEventObject<globalThis.DragEvent>;

interface CanvasView {
  viewWidthMm: number;
  viewHeightMm: number;
  viewOriginXMm: number;
  viewOriginYMm: number;
  pageRects: Array<{ x: number; y: number; width: number; height: number }>;
  pageHeightMm: number;
  bleedMm: number;
  safeMm: number;
  pageCount: number;
}

function photoAssetInput(photo: ProjectPhoto | undefined) {
  if (!photo) return {};
  const dpis = Object.values(photo.dpi)
    .map((entry) => entry.dpi)
    .filter((value) => Number.isFinite(value) && value > 0);
  return {
    ...(photo.width ? { widthPx: photo.width } : {}),
    ...(photo.height ? { heightPx: photo.height } : {}),
    ...(dpis.length > 0 ? { dpi: Math.max(...dpis) } : {}),
  };
}

function useElementSize(ref: RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 900, height: 620 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

interface DragState {
  ids: string[];
  primaryId: string;
  primaryElement: DocumentElement;
  startX: number;
  startY: number;
  nodeStart: Record<string, { x: number; y: number }>;
}

export function EditorCanvas({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const view = useEditorStore((state) => state.view);
  const pageMode = useEditorStore((state) => state.pageMode);
  const activePage = useEditorStore((state) => state.activePage);
  const zoom = useEditorStore((state) => state.zoom);
  const panTool = useEditorStore((state) => state.panTool);
  const panReset = useEditorStore((state) => state.panReset);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const guidesVisible = useEditorStore((state) => state.guidesVisible);
  const execute = useEditorStore((state) => state.execute);
  const select = useEditorStore((state) => state.select);
  const clearSelection = useEditorStore((state) => state.clearSelection);
  const focusPage = useEditorStore((state) => state.focusPage);
  const beginTextEditing = useEditorStore((state) => state.beginTextEditing);
  const finishTextEditing = useEditorStore((state) => state.finishTextEditing);
  const editingTextId = useEditorStore((state) => state.editingTextId);
  const textEditCaret = useEditorStore((state) => state.textEditCaret);
  const updateText = useEditorStore((state) => state.updateText);
  const addPhotoAt = useEditorStore((state) => state.addPhotoAt);
  const addStickerAt = useEditorStore((state) => state.addStickerAt);
  const addQrAt = useEditorStore((state) => state.addQrAt);
  const updatePhoto = useEditorStore((state) => state.updatePhoto);
  const swapPhotos = useEditorStore((state) => state.swapPhotos);
  const setNotice = useEditorStore((state) => state.setNotice);
  const lowQuality = useEditorStore((state) => state.previewLowQuality);
  const adjustmentPreview = useEditorStore((state) => state.adjustmentPreview);
  const cropDraft = useEditorStore((state) => state.cropDraft);
  const setCropDraft = useEditorStore((state) => state.setCropDraft);

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const transformEndRef = useRef<() => void>(() => {});
  const transformEndPendingRef = useRef(false);
  const boundTransformNodesRef = useRef(new WeakSet<Konva.Group>());
  const [textDraft, setTextDraft] = useState<SceneTextOverride | null>(null);
  const verticalGuideRef = useRef<Konva.Line>(null);
  const horizontalGuideRef = useRef<Konva.Line>(null);
  const nodeRefs = useRef(new Map<string, Konva.Group>());
  const dragRef = useRef<DragState | null>(null);
  const pinchRef = useRef<{
    distance: number;
    zoom: number;
    centerX: number;
    centerY: number;
    panX: number;
    panY: number;
    crop?: Crop;
    elementId?: string;
  } | null>(null);
  const size = useElementSize(containerRef);
  const viewKey =
    view.kind === "cover"
      ? "cover"
      : `spread-${view.index}-${pageMode ? `page-${activePage}` : "spread"}`;
  const [panState, setPanState] = useState({ key: viewKey, x: 0, y: 0 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [middlePressed, setMiddlePressed] = useState(false);
  const panActive = panTool || spacePressed || middlePressed;
  const [cropModeId, setCropModeId] = useState<string | null>(null);
  const [cropPreview, setCropPreview] = useState<{ elementId: string; crop: Crop } | null>(null);
  const cropDragRef = useRef<{
    elementId: string;
    startClientX: number;
    startClientY: number;
    crop: Crop;
    travelXMm: number;
    travelYMm: number;
  } | null>(null);
  const cropCommitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchPanRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(
    null,
  );
  const multiTouchRef = useRef(false);
  const [isPanning, setIsPanning] = useState(false);

  const photos = useMemo(
    () => new Map(project.photos.map((photo) => [photo.id, photo])),
    [project.photos],
  );
  const scenePhotos = useMemo(
    () =>
      new Map(
        project.photos.map((photo) => [
          photo.id,
          {
            previewUrl: photo.previewUrl,
            thumbUrl: photo.thumbUrl,
            widthPx: photo.width,
            heightPx: photo.height,
          },
        ]),
      ),
    [project.photos],
  );

  const spread = document
    ? view.kind === "cover"
      ? document.cover
      : document.spreads[view.index]
    : null;

  const canvasView: CanvasView | null = useMemo(() => {
    if (!document) return null;
    if (view.kind === "cover") {
      const geometry = coverGeometry(document);
      if (pageMode) {
        const page = geometry.pageRects[activePage];
        if (page && page.width > 0) {
          return {
            viewWidthMm: page.width + geometry.bleedMm * 2,
            viewHeightMm: page.height + geometry.bleedMm * 2,
            viewOriginXMm: page.x - geometry.bleedMm,
            viewOriginYMm: page.y - geometry.bleedMm,
            pageRects: geometry.pageRects,
            pageHeightMm: geometry.trimHeightMm,
            bleedMm: geometry.bleedMm,
            safeMm: geometry.safeMm,
            pageCount: 3,
          };
        }
      }
      return {
        viewWidthMm: geometry.viewWidthMm,
        viewHeightMm: geometry.viewHeightMm,
        viewOriginXMm: geometry.viewOriginXMm,
        viewOriginYMm: geometry.viewOriginYMm,
        pageRects: geometry.pageRects,
        pageHeightMm: geometry.trimHeightMm,
        bleedMm: geometry.bleedMm,
        safeMm: geometry.safeMm,
        pageCount: 3,
      };
    }
    const geometry = interiorGeometry(document);
    if (pageMode) {
      const page = geometry.pageRects[Math.min(activePage, geometry.pageRects.length - 1)];
      if (!page) return null;
      return {
        viewWidthMm: geometry.pageWidthMm + geometry.bleedMm * 2,
        viewHeightMm: geometry.pageHeightMm + geometry.bleedMm * 2,
        viewOriginXMm: page.x - geometry.bleedMm,
        viewOriginYMm: -geometry.bleedMm,
        pageRects: [page],
        pageHeightMm: geometry.pageHeightMm,
        bleedMm: geometry.bleedMm,
        safeMm: geometry.safeMm,
        pageCount: geometry.pageCount,
      };
    }
    return {
      viewWidthMm: geometry.spreadWidthMm + geometry.bleedMm * 2,
      viewHeightMm: geometry.spreadHeightMm + geometry.bleedMm * 2,
      viewOriginXMm: -geometry.bleedMm,
      viewOriginYMm: -geometry.bleedMm,
      pageRects: geometry.pageRects,
      pageHeightMm: geometry.spreadHeightMm,
      bleedMm: geometry.bleedMm,
      safeMm: geometry.safeMm,
      pageCount: geometry.pageCount,
    };
  }, [document, view, pageMode, activePage]);

  const guides = useMemo(() => {
    if (!document) return [];
    const all = view.kind === "cover" ? coverGuides(document) : interiorGuides(document);
    if (!pageMode || view.kind === "cover" || !canvasView) return all;
    const left = canvasView.viewOriginXMm;
    const right = left + canvasView.viewWidthMm;
    return all.filter(
      (guide) =>
        guide.orientation === "horizontal" ||
        (guide.positionMm >= left - 0.01 && guide.positionMm <= right + 0.01),
    );
  }, [document, view, pageMode, canvasView]);

  const fitScale = useMemo(() => {
    if (!canvasView) return 1;
    return Math.min(
      (size.width - 88) / canvasView.viewWidthMm,
      (size.height - 88) / canvasView.viewHeightMm,
    );
  }, [canvasView, size]);
  const scale = useMemo(() => Math.max(0.15, fitScale * zoom), [fitScale, zoom]);
  // The effective scale at zoom 1, accounting for the minimum fit clamp.
  const anchorFitScale = scale / zoom;

  const offset = useMemo(() => {
    if (!canvasView) return { x: 0, y: 0 };
    return {
      x: (size.width - canvasView.viewWidthMm * scale) / 2,
      y: (size.height - canvasView.viewHeightMm * scale) / 2,
    };
  }, [canvasView, size, scale]);

  const panBoundsForView = useMemo(() => {
    if (!canvasView) return null;
    return panBounds({
      viewport: size,
      viewSize: { width: canvasView.viewWidthMm, height: canvasView.viewHeightMm },
      zoom,
      fitScale: anchorFitScale,
    });
  }, [anchorFitScale, canvasView, size, zoom]);
  const panKey = `${viewKey}:${panReset}`;
  const storedPan = panState.key === panKey ? panState : { key: panKey, x: 0, y: 0 };
  const pan = panBoundsForView
    ? clampPan({ x: storedPan.x, y: storedPan.y }, panBoundsForView)
    : { x: storedPan.x, y: storedPan.y };

  function updatePan(next: { x: number; y: number }) {
    const clamped = panBoundsForView ? clampPan(next, panBoundsForView) : next;
    setPanState({ key: panKey, x: clamped.x, y: clamped.y });
  }

  // Konva registers drag candidates on touchstart. When a second finger joins
  // for a pinch, discard those candidates and stop any active element or
  // transformer drag so the gesture cannot move/transform the document (and
  // so Konva keeps delivering move events to the Stage).
  function cancelTouchDrags(stage: Konva.Stage | null) {
    if (!stage) return;
    const dd = (
      KonvaRuntime as unknown as {
        DD: {
          _dragElements: Map<string, { node: Konva.Node; dragStatus: string }>;
        };
      }
    ).DD;
    for (const [key, entry] of [...dd._dragElements]) {
      if (entry.node.getStage() !== stage) continue;
      if (entry.dragStatus === "ready") {
        dd._dragElements.delete(key);
        continue;
      }
      if (entry.node === (stage as unknown as Konva.Node)) continue;
      const drag = dragRef.current;
      if (drag) {
        for (const id of drag.ids) {
          const start = drag.nodeStart[id];
          const target = nodeRefs.current.get(id);
          if (start && target) target.position({ x: start.x, y: start.y });
        }
        dragRef.current = null;
      }
      entry.node.stopDrag();
    }
  }

  const visibleElements = useMemo(() => {
    if (!spread) return [];
    if (!pageMode || view.kind === "cover" || !canvasView) return spread.elements;
    const page = canvasView.pageRects[activePage] ?? canvasView.pageRects[0];
    if (!page) return spread.elements;
    return spread.elements.filter((element) => {
      const center = element.x + element.w / 2;
      return (
        center >= page.x - canvasView.bleedMm && center <= page.x + page.width + canvasView.bleedMm
      );
    });
  }, [spread, pageMode, view, canvasView, activePage]);

  const selectedElements = useMemo(
    () => visibleElements.filter((element) => selectedIds.includes(element.id)),
    [visibleElements, selectedIds],
  );

  const selectedText = useMemo(() => {
    if (selectedElements.length !== 1) return null;
    const element = selectedElements[0];
    return element?.type === "text" ? element : null;
  }, [selectedElements]);

  const updateTextDraft = useCallback(
    (
      elementId: string,
      rect: { x: number; y: number; w: number; h: number; fontSizePt: number } | null,
    ) => {
      setTextDraft((current) => {
        if (!rect) return current?.elementId === elementId ? null : current;
        return {
          elementId,
          x: rect.x,
          y: rect.y,
          w: rect.w,
          h: rect.h,
          fontSizePt: rect.fontSizePt,
        };
      });
    },
    [],
  );
  const editingElement = useMemo(
    () =>
      editingTextId
        ? (spread?.elements.find(
            (element) => element.id === editingTextId && element.type === "text",
          ) as TextElement | undefined)
        : undefined,
    [editingTextId, spread],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.code !== "Space") return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (target?.isContentEditable) return;
      setSpacePressed(true);
      if (event.target === window.document.body) event.preventDefault();
    }
    function onKeyUp(event: KeyboardEvent) {
      if (event.code === "Space") setSpacePressed(false);
    }
    function onBlur() {
      setSpacePressed(false);
      setMiddlePressed(false);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setCropModeId(null);
      setCropPreview(null);
      setCropDraft(null);
      cropDragRef.current = null;
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (cropCommitRef.current) clearTimeout(cropCommitRef.current);
    };
  }, [setCropDraft]);

  useEffect(() => {
    const transformer = transformerRef.current;
    if (!transformer) return;
    const nodes = selectedElements
      .filter((element) => !element.locked)
      .map((element) => nodeRefs.current.get(element.id))
      .filter((node): node is Konva.Group => Boolean(node));
    transformer.nodes(nodes);
    transformer.getLayer()?.batchDraw();
  }, [selectedElements, scale, pageMode, view]);

  function scheduleTransformEnd() {
    if (transformEndPendingRef.current) return;
    transformEndPendingRef.current = true;
    window.setTimeout(() => {
      transformEndPendingRef.current = false;
      transformEndRef.current();
    }, 0);
  }

  function registerNode(id: string) {
    return (node: Konva.Group | null) => {
      if (!node) {
        nodeRefs.current.delete(id);
        return;
      }
      nodeRefs.current.set(id, node);
      if (!boundTransformNodesRef.current.has(node)) {
        boundTransformNodesRef.current.add(node);
        node.on("transformend", scheduleTransformEnd);
      }
    };
  }

  function hideGuides() {
    verticalGuideRef.current?.visible(false);
    horizontalGuideRef.current?.visible(false);
  }

  function showGuide(orientation: "vertical" | "horizontal", positionMm: number, view: CanvasView) {
    if (orientation === "vertical") {
      const line = verticalGuideRef.current;
      if (!line) return;
      const x = positionMm * scale;
      line.points([x, -view.bleedMm * scale, x, (view.pageHeightMm + view.bleedMm) * scale]);
      line.visible(true);
    } else {
      const line = horizontalGuideRef.current;
      if (!line) return;
      const y = positionMm * scale;
      line.points([-view.bleedMm * scale, y, (view.viewWidthMm - view.bleedMm) * scale, y]);
      line.visible(true);
    }
  }

  function beginCrop(element: PhotoFrameElement) {
    select(element.id);
    setCropModeId(element.id);
    setCropPreview({ elementId: element.id, crop: element.crop });
  }

  function startCropDrag(element: PhotoFrameElement, event: PointerEvent) {
    const mouse = event.evt as MouseEvent;
    const crop = cropPreview?.elementId === element.id ? cropPreview.crop : element.crop;
    const photo = element.photoId ? photos.get(element.photoId) : undefined;
    const geometry =
      photo?.width && photo.height
        ? frameImageGeometry({
            imageWidthPx: photo.width,
            imageHeightPx: photo.height,
            frameWidth: element.w,
            frameHeight: element.h,
            crop,
          })
        : null;
    if (!geometry || (geometry.travelX <= 0.05 && geometry.travelY <= 0.05)) {
      setNotice(t("panLocked"));
    }
    cropDragRef.current = {
      elementId: element.id,
      startClientX: mouse.clientX,
      startClientY: mouse.clientY,
      crop,
      travelXMm: geometry?.travelX ?? 0,
      travelYMm: geometry?.travelY ?? 0,
    };
    setCropPreview({ elementId: element.id, crop });
    setCropDraft({ elementId: element.id, crop });
  }

  function handleCropMove(event: KonvaEventObject<MouseEvent>) {
    const drag = cropDragRef.current;
    if (!drag) return;
    const dxMm = (event.evt.clientX - drag.startClientX) / scale;
    const dyMm = (event.evt.clientY - drag.startClientY) / scale;
    const next = {
      ...drag.crop,
      panX:
        drag.travelXMm > 0.05
          ? Math.max(0, Math.min(1, drag.crop.panX + dxMm / drag.travelXMm))
          : drag.crop.panX,
      panY:
        drag.travelYMm > 0.05
          ? Math.max(0, Math.min(1, drag.crop.panY + dyMm / drag.travelYMm))
          : drag.crop.panY,
    };
    setCropPreview({ elementId: drag.elementId, crop: next });
    setCropDraft({ elementId: drag.elementId, crop: next });
  }

  function commitCrop() {
    const preview = cropPreview;
    if (!preview) return;
    updatePhoto(preview.elementId, { crop: preview.crop });
    setCropPreview(null);
    setCropDraft(null);
    cropDragRef.current = null;
  }

  function scheduleCropCommit(next: { elementId: string; crop: Crop }) {
    setCropPreview(next);
    setCropDraft(next);
    if (cropCommitRef.current) clearTimeout(cropCommitRef.current);
    cropCommitRef.current = setTimeout(() => {
      updatePhoto(next.elementId, { crop: next.crop });
      setCropPreview(null);
      setCropDraft(null);
      cropCommitRef.current = null;
    }, 500);
  }

  function handleCropEnd() {
    cropDragRef.current = null;
    commitCrop();
  }

  function findPhotoFrameAt(xMm: number, yMm: number): PhotoFrameElement | undefined {
    return visibleElements
      .slice()
      .sort((left, right) => right.z - left.z)
      .find(
        (element) =>
          element.type === "photo-frame" &&
          xMm >= element.x &&
          xMm <= element.x + element.w &&
          yMm >= element.y &&
          yMm <= element.y + element.h &&
          !elementOnEndPaper(element),
      ) as PhotoFrameElement | undefined;
  }

  function handlePointerDown(element: DocumentElement, event: PointerEvent) {
    // Let touch events bubble so a second finger can start a pinch even when
    // the first finger landed on a frame. Mouse presses stay scoped to the frame.
    if (event.evt.type !== "touchstart") event.cancelBubble = true;
    if (panActive) return;
    if (elementOnEndPaper(element)) {
      setNotice(t("endPaperLocked"));
      return;
    }
    if (cropModeId && cropModeId !== element.id) {
      commitCrop();
      setCropModeId(null);
    }
    if (element.type === "photo-frame" && cropModeId === element.id) {
      startCropDrag(element, event);
      return;
    }
    if (pointerShift(event)) {
      select(element.id, true);
    } else if (!selectedIds.includes(element.id)) {
      select(element.id);
    }
  }

  function handleDrop(event: ReactDragEvent<HTMLDivElement>) {
    event.preventDefault();
    const photoId = event.dataTransfer.getData("application/x-luma-photo");
    const stickerId = event.dataTransfer.getData("application/x-luma-sticker");
    const qrUrl = event.dataTransfer.getData("application/x-luma-qr");
    if (!photoId && !stickerId && !qrUrl) return;
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const mmX = (event.clientX - rect.left - pan.x - contentX) / scale;
    const mmY = (event.clientY - rect.top - pan.y - contentY) / scale;
    if (isEndPaperAt(mmX, mmY)) {
      setNotice(t("endPaperLocked"));
      return;
    }
    const target = findPhotoFrameAt(mmX, mmY);
    if (photoId) {
      const photo = photos.get(photoId);
      const asset = photoAssetInput(photo);
      if (target) {
        updatePhoto(target.id, { photoId, asset });
      } else {
        addPhotoAt(photoId, mmX, mmY, asset);
      }
      return;
    }
    if (stickerId) {
      addStickerAt(stickerId, mmX, mmY);
      return;
    }
    if (qrUrl) addQrAt(qrUrl, mmX, mmY);
  }

  function handleDragStart(element: DocumentElement, event: CanvasDragEvent) {
    if (multiTouchRef.current) {
      event.target.stopDrag();
      return;
    }
    if (panActive || !canvasView || !spread) return;
    const currentSelected = useEditorStore.getState().selectedIds;
    const ids = currentSelected.includes(element.id) ? currentSelected : [element.id];
    if (!currentSelected.includes(element.id)) select(element.id);
    const nodeStart: Record<string, { x: number; y: number }> = {};
    for (const id of ids) {
      const node = nodeRefs.current.get(id);
      if (node) nodeStart[id] = { x: node.x(), y: node.y() };
    }
    const node = event.target as unknown as Konva.Group;
    dragRef.current = {
      ids,
      primaryId: element.id,
      primaryElement: element,
      startX: node.x(),
      startY: node.y(),
      nodeStart,
    };
  }

  function handleDragMove(element: DocumentElement, event: CanvasDragEvent) {
    const drag = dragRef.current;
    if (!drag || !canvasView || !spread) return;
    const node = event.target as unknown as Konva.Group;
    const others = spread.elements.filter((entry) => !drag.ids.includes(entry.id));
    const pageLines = pageSnapLines(
      canvasView.pageRects.map((rect) => ({ x: rect.x, width: rect.width })),
      canvasView.pageHeightMm,
      canvasView.safeMm,
    );
    const elementLines = elementSnapLines(others);
    const vertical: SnapTargetLine[] = [...pageLines.vertical, ...elementLines.vertical];
    const horizontal: SnapTargetLine[] = [...pageLines.horizontal, ...elementLines.horizontal];
    const proposed = {
      x: element.x + (node.x() - drag.startX) / scale,
      y: element.y + (node.y() - drag.startY) / scale,
      w: element.w,
      h: element.h,
    };
    const threshold = Math.max(1.5, 8 / scale);
    const snapped = snapRect(proposed, {
      thresholdMm: threshold,
      verticalLines: vertical,
      horizontalLines: horizontal,
    });
    const deltaX = snapped.x - element.x;
    const deltaY = snapped.y - element.y;

    for (const id of drag.ids) {
      const start = drag.nodeStart[id];
      const target = nodeRefs.current.get(id);
      if (!start || !target) continue;
      target.position({ x: start.x + deltaX * scale, y: start.y + deltaY * scale });
    }
    hideGuides();
    for (const guide of snapped.guides) {
      showGuide(guide.orientation, guide.positionMm, canvasView);
    }
  }

  function handleDragEnd(_element: DocumentElement, event: CanvasDragEvent) {
    const drag = dragRef.current;
    dragRef.current = null;
    hideGuides();
    if (!drag) return;
    const node = event.target as unknown as Konva.Group;
    const dxMm = (node.x() - drag.startX) / scale;
    const dyMm = (node.y() - drag.startY) / scale;

    if (drag.primaryElement.type === "photo-frame" && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const pointer = event.evt as MouseEvent;
      const xMm = (pointer.clientX - rect.left - pan.x - contentX) / scale;
      const yMm = (pointer.clientY - rect.top - pan.y - contentY) / scale;
      const target = findPhotoFrameAt(xMm, yMm);
      if (target && target.id !== drag.primaryId) {
        for (const id of drag.ids) {
          const start = drag.nodeStart[id];
          const targetNode = nodeRefs.current.get(id);
          if (start && targetNode) targetNode.position(start);
        }
        swapPhotos(drag.primaryId, target.id);
        return;
      }
    }

    if (Math.abs(dxMm) < 0.01 && Math.abs(dyMm) < 0.01) return;
    execute({ type: "move-elements", elementIds: drag.ids, dxMm, dyMm });
  }

  function handleTransformEnd() {
    const transformer = transformerRef.current;
    if (!transformer || !spread) return;
    const entries = transformer.nodes().flatMap((node) => {
      const id = node.id();
      const element = spread.elements.find((entry) => entry.id === id);
      if (!element) return [];
      const scaleX = node.scaleX();
      const scaleY = node.scaleY();
      node.scaleX(1);
      node.scaleY(1);
      const corner = Math.abs(scaleX - 1) > 0.0001 && Math.abs(scaleY - 1) > 0.0001;
      return [
        {
          elementId: id,
          x: node.x() / scale,
          y: node.y() / scale,
          w: Math.max(4, element.w * scaleX),
          h: Math.max(4, element.h * scaleY),
          rotation: node.rotation(),
          ...(element.type === "text" && corner
            ? {
                fontSizePt: Math.max(
                  4,
                  Math.min(240, element.style.fontSizePt * Math.sqrt(scaleX * scaleY)),
                ),
              }
            : {}),
        },
      ];
    });
    if (entries.length > 0) execute({ type: "set-elements-rect", elements: entries });
  }

  useLayoutEffect(() => {
    transformEndRef.current = handleTransformEnd;
  });

  const handleAutoGrow = useCallback(
    (element: TextElement, heightMm: number) => {
      if (!element.style.autoFit) return;
      if (Math.abs(heightMm - element.h) <= 0.35) return;
      const nextHeight = Math.max(4, Math.round(heightMm * 10) / 10);
      // Text boxes have a 4 mm minimum. Stop once the rounded target matches the
      // current height so short lines cannot keep re-issuing the same update.
      if (Math.abs(nextHeight - element.h) < 0.05) return;
      updateText(element.id, { h: nextHeight });
    },
    [updateText],
  );

  function handleWheel(event: KonvaEventObject<WheelEvent>) {
    event.evt.preventDefault();
    if (cropModeId && spread) {
      const element = spread.elements.find(
        (entry): entry is PhotoFrameElement =>
          entry.type === "photo-frame" && entry.id === cropModeId,
      );
      if (element) {
        const current = cropPreview?.elementId === cropModeId ? cropPreview.crop : element.crop;
        const nextZoom = Math.max(
          CROP_ZOOM_MIN,
          Math.min(CROP_ZOOM_MAX, current.zoom * (1 - event.evt.deltaY * 0.0015)),
        );
        scheduleCropCommit({
          elementId: cropModeId,
          crop: { ...current, zoom: nextZoom },
        });
        return;
      }
    }
    if (event.evt.ctrlKey || event.evt.metaKey) {
      const nextZoom = Math.max(0.25, Math.min(3, zoom * (1 - event.evt.deltaY * 0.0015)));
      if (!canvasView) {
        useEditorStore.getState().setZoom(nextZoom);
        return;
      }
      const rect = containerRef.current?.getBoundingClientRect();
      const point = {
        x: event.evt.clientX - (rect?.left ?? 0),
        y: event.evt.clientY - (rect?.top ?? 0),
      };
      const anchored = zoomPanAnchor({
        point,
        pan,
        zoom,
        nextZoom,
        fitScale: anchorFitScale,
        viewport: size,
        viewSize: { width: canvasView.viewWidthMm, height: canvasView.viewHeightMm },
      });
      useEditorStore.getState().setZoom(anchored.zoom);
      setPanState({ key: panKey, ...anchored.pan });
      return;
    }
    if (event.evt.shiftKey && event.evt.deltaX === 0) {
      updatePan({ x: pan.x - event.evt.deltaY, y: pan.y });
      return;
    }
    updatePan({
      x: pan.x - event.evt.deltaX,
      y: pan.y - event.evt.deltaY,
    });
  }

  function handleTouchStart(event: KonvaEventObject<TouchEvent>) {
    const touches = event.evt.touches;
    multiTouchRef.current = touches.length >= 2;
    if (touches.length === 1 && !panActive) {
      const touch = touches[0];
      if (touch && event.target === event.target.getStage()) {
        touchPanRef.current = {
          startX: touch.clientX,
          startY: touch.clientY,
          panX: pan.x,
          panY: pan.y,
        };
      }
      return;
    }
    if (touches.length !== 2) return;
    touchPanRef.current = null;
    const [first, second] = [touches[0], touches[1]];
    if (!first || !second) return;
    // A drag already in progress on the hand tool must yield to the pinch so
    // the first finger does not keep panning underneath the two-finger zoom.
    let basePan = pan;
    const stage = event.target.getStage();
    if (stage?.isDragging()) {
      basePan = { x: stage.x(), y: stage.y() };
    }
    cancelTouchDrags(stage);
    if (stage?.isDragging()) {
      stage.stopDrag();
      setIsPanning(false);
    }
    const cropTarget = cropModeId
      ? (spread?.elements.find(
          (element): element is PhotoFrameElement =>
            element.type === "photo-frame" && element.id === cropModeId,
        ) ?? null)
      : null;
    pinchRef.current = {
      distance: Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY),
      zoom,
      centerX: (first.clientX + second.clientX) / 2,
      centerY: (first.clientY + second.clientY) / 2,
      panX: basePan.x,
      panY: basePan.y,
      ...(cropTarget
        ? {
            crop: cropPreview?.elementId === cropTarget.id ? cropPreview.crop : cropTarget.crop,
            elementId: cropTarget.id,
          }
        : {}),
    };
  }

  function handleTouchMove(event: KonvaEventObject<TouchEvent>) {
    const touches = event.evt.touches;
    multiTouchRef.current = touches.length >= 2;
    const single = touchPanRef.current;
    if (single && touches.length === 1) {
      const touch = touches[0];
      if (!touch) return;
      event.evt.preventDefault();
      updatePan({
        x: single.panX + (touch.clientX - single.startX),
        y: single.panY + (touch.clientY - single.startY),
      });
      return;
    }
    const pinch = pinchRef.current;
    if (!pinch || touches.length !== 2) return;
    event.evt.preventDefault();
    const [first, second] = [touches[0], touches[1]];
    if (!first || !second) return;
    const distance = Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
    const centerX = (first.clientX + second.clientX) / 2;
    const centerY = (first.clientY + second.clientY) / 2;
    if (pinch.crop && pinch.elementId) {
      scheduleCropCommit({
        elementId: pinch.elementId,
        crop: setCropZoom(pinch.crop, pinch.crop.zoom * (distance / pinch.distance)),
      });
      return;
    }
    if (!canvasView) return;
    const nextZoom = Math.max(0.25, Math.min(3, pinch.zoom * (distance / pinch.distance)));
    const rect = containerRef.current?.getBoundingClientRect();
    const anchored = zoomPanAnchor({
      point: {
        x: pinch.centerX - (rect?.left ?? 0),
        y: pinch.centerY - (rect?.top ?? 0),
      },
      pan: { x: pinch.panX, y: pinch.panY },
      zoom: pinch.zoom,
      nextZoom,
      fitScale: anchorFitScale,
      viewport: size,
      viewSize: { width: canvasView.viewWidthMm, height: canvasView.viewHeightMm },
    });
    useEditorStore.getState().setZoom(anchored.zoom);
    setPanState({
      key: panKey,
      x: anchored.pan.x + (centerX - pinch.centerX),
      y: anchored.pan.y + (centerY - pinch.centerY),
    });
  }

  function handleTouchEnd(event: KonvaEventObject<TouchEvent>) {
    if (event.evt.touches.length === 0) touchPanRef.current = null;
    if (event.evt.touches.length < 2) {
      pinchRef.current = null;
      multiTouchRef.current = false;
    }
  }

  if (!document || !spread || !canvasView) {
    return <div ref={containerRef} className="h-full w-full" />;
  }

  const activeSpread = spread;
  const activeCanvasView = canvasView;
  const contentX = offset.x - activeCanvasView.viewOriginXMm * scale;
  const contentY = offset.y - activeCanvasView.viewOriginYMm * scale;
  const spreadLocked = activeSpread.locked;
  const endPaperRects = activeSpread.pages
    .map((page, index) => {
      if (!page.endPaper) return null;
      const rect =
        pageMode && view.kind !== "cover"
          ? activeCanvasView.pageRects[0]
          : activeCanvasView.pageRects[index];
      return rect ? { page, rect } : null;
    })
    .filter(
      (
        entry,
      ): entry is {
        page: (typeof activeSpread.pages)[number];
        rect: (typeof activeCanvasView.pageRects)[number];
      } => Boolean(entry),
    );
  function isEndPaperAt(xMm: number, yMm: number): boolean {
    if (pageMode && view.kind !== "cover") {
      if (!activeSpread.pages[activePage]?.endPaper) return false;
      const rect = activeCanvasView.pageRects[0];
      return Boolean(
        rect &&
        xMm >= rect.x &&
        xMm <= rect.x + rect.width &&
        yMm >= rect.y &&
        yMm <= rect.y + rect.height,
      );
    }
    return activeCanvasView.pageRects.some((rect, index) => {
      if (!activeSpread.pages[index]?.endPaper) return false;
      return (
        xMm >= rect.x && xMm <= rect.x + rect.width && yMm >= rect.y && yMm <= rect.y + rect.height
      );
    });
  }
  function elementOnEndPaper(element: DocumentElement): boolean {
    return isEndPaperAt(element.x + element.w / 2, element.y + element.h / 2);
  }
  function focusPageAtPointer() {
    if (!document || !stageRef.current) return;
    const pointer = stageRef.current.getPointerPosition();
    if (!pointer) return;
    const mmX = (pointer.x - pan.x - contentX) / scale;
    const mmY = (pointer.y - pan.y - contentY) / scale;
    const page = pageIndexForPoint(document, view, mmX, mmY);
    if (page !== null) focusPage(page);
  }
  function commitTextEdit(content: string, heightMm: number) {
    if (!editingTextId) return;
    if (content.trim().length === 0) {
      execute({ type: "remove-elements", elementIds: [editingTextId] });
      return;
    }
    updateText(editingTextId, { content, h: heightMm });
  }
  function finishTextEdit() {
    finishTextEditing();
    requestAnimationFrame(() => containerRef.current?.focus({ preventScroll: true }));
  }
  const keepRatio =
    selectedElements.length > 0 &&
    selectedElements.every((element) => element.type === "photo-frame" || element.type === "text");
  const trimOriginXMm = activeCanvasView.viewOriginXMm + activeCanvasView.bleedMm;
  const trimOriginYMm = activeCanvasView.viewOriginYMm + activeCanvasView.bleedMm;
  const sceneBoxes = sceneElementBoxes(
    activeSpread,
    scale,
    activeCanvasView.viewOriginXMm,
    activeCanvasView.viewOriginYMm,
  ).map((box) => ({
    ...box,
    x: box.x + pan.x + offset.x,
    y: box.y + pan.y + offset.y,
  }));
  const trimRect = {
    x: pan.x + offset.x + (trimOriginXMm - activeCanvasView.viewOriginXMm) * scale,
    y: pan.y + offset.y + (trimOriginYMm - activeCanvasView.viewOriginYMm) * scale,
    w: (activeCanvasView.viewWidthMm - activeCanvasView.bleedMm * 2) * scale,
    h: (activeCanvasView.viewHeightMm - activeCanvasView.bleedMm * 2) * scale,
  };

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full touch-none overflow-hidden ${
        panActive ? (isPanning ? "cursor-grabbing" : "cursor-grab") : ""
      }`}
      role="application"
      data-scene-boxes={JSON.stringify(sceneBoxes)}
      data-trim-rect={JSON.stringify(trimRect)}
      aria-label="Photo book design canvas"
      tabIndex={-1}
      aria-describedby="canvas-help"
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDrop={handleDrop}
    >
      <p id="canvas-help" className="sr-only">
        Design canvas. Use arrow keys to move the selection, shift plus arrow keys for larger steps.
        Alt or Option plus arrow keys resize a selected text box. Text grips resize with arrow keys,
        shift for larger steps. Press delete to remove, Control or Command D to duplicate, Control
        or Command C and V to copy and paste. Press H for the pan tool, or hold space and drag to
        pan; pinch to zoom. Press 0 to fit the book to the screen.
      </p>
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={pan.x}
        y={pan.y}
        draggable={panActive}
        dragBoundFunc={(position) => {
          if (!panBoundsForView) return position;
          return clampPan(position, panBoundsForView);
        }}
        onWheel={handleWheel}
        onMouseMove={handleCropMove}
        onTouchStart={(event) => {
          handleTouchStart(event);
          if (!panActive && event.target === event.target.getStage()) focusPageAtPointer();
        }}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onDragStart={(event) => {
          if (event.target === stageRef.current) setIsPanning(true);
        }}
        onDragEnd={(event) => {
          if (event.target === stageRef.current) {
            setIsPanning(false);
            updatePan({ x: event.target.x(), y: event.target.y() });
          }
        }}
        onMouseDown={(event) => {
          if (panTool || spacePressed) return;
          if (event.evt.button === 1) {
            setMiddlePressed(true);
            return;
          }
          if (event.target === event.target.getStage()) {
            focusPageAtPointer();
            clearSelection();
          }
        }}
        onMouseUp={() => {
          setMiddlePressed(false);
          setIsPanning(false);
          handleCropEnd();
        }}
        onMouseLeave={() => {
          setMiddlePressed(false);
          setIsPanning(false);
          handleCropEnd();
        }}
      >
        <Layer>
          <Group x={contentX} y={contentY} listening={!panActive}>
            <Rect
              x={canvasView.viewOriginXMm * scale}
              y={canvasView.viewOriginYMm * scale}
              width={canvasView.viewWidthMm * scale}
              height={canvasView.viewHeightMm * scale}
              fill="#f4ede3"
              shadowColor="#36140b"
              shadowBlur={18}
              shadowOpacity={0.12}
              shadowOffsetY={8}
              listening={false}
            />
            <SpreadScene
              document={document}
              spread={spread}
              scale={scale}
              pageRects={canvasView.pageRects}
              photos={scenePhotos}
              showPageBorder
              clipRect={{
                x: canvasView.viewOriginXMm,
                y: canvasView.viewOriginYMm,
                width: canvasView.viewWidthMm,
                height: canvasView.viewHeightMm,
              }}
              visibleElementIds={new Set(visibleElements.map((element) => element.id))}
              chrome={{
                dpiBadges: true,
                cropModeId,
                editingTextId,
                lowQuality,
                gutterGuide: true,
                selectedIds: new Set(selectedIds),
                overflowLabel: t("textOverflow"),
              }}
              overrides={{
                crop: cropPreview ?? cropDraft,
                adjustments: adjustmentPreview,
                text: textDraft,
              }}
              handlers={{
                onPointerDown: handlePointerDown,
                onDragStart: handleDragStart,
                onDragMove: handleDragMove,
                onDragEnd: handleDragEnd,
                onEnterCrop: beginCrop,
                onEnterEdit: (element, point) => beginTextEditing(element.id, point),
                register: (id, node) => registerNode(id)(node),
                onAutoGrow: handleAutoGrow,
                draggable: (element) =>
                  !panActive &&
                  !element.locked &&
                  !spreadLocked &&
                  !elementOnEndPaper(element) &&
                  cropModeId !== element.id,
              }}
            />
            {view.kind === "cover" && canvasView.pageRects.length === 3
              ? (
                  [
                    ["BACK COVER", canvasView.pageRects[0]!],
                    ["SPINE", canvasView.pageRects[1]!],
                    ["FRONT COVER", canvasView.pageRects[2]!],
                  ] as const
                ).map(([label, rect]) => (
                  <KonvaText
                    key={label}
                    text={label}
                    x={rect.x * scale + 2}
                    y={rect.y * scale + 2}
                    fontSize={Math.max(8, 2.6 * scale)}
                    fontStyle="bold"
                    letterSpacing={0.8}
                    fill="#7a6a5d"
                    listening={false}
                  />
                ))
              : null}
            {guidesVisible
              ? guides.map((guide) => (
                  <Line
                    key={guide.id}
                    points={
                      guide.orientation === "vertical"
                        ? [
                            guide.positionMm * scale,
                            -canvasView.bleedMm * scale,
                            guide.positionMm * scale,
                            (canvasView.pageHeightMm + canvasView.bleedMm) * scale,
                          ]
                        : [
                            -canvasView.bleedMm * scale,
                            guide.positionMm * scale,
                            ((canvasView.pageRects.at(-1)?.x ?? 0) +
                              (canvasView.pageRects.at(-1)?.width ?? 0) +
                              canvasView.bleedMm) *
                              scale,
                            guide.positionMm * scale,
                          ]
                    }
                    stroke={
                      guide.kind === "safe"
                        ? "#4f8f7a"
                        : guide.kind === "spine" || guide.kind === "fold"
                          ? "#c9653f"
                          : "#b9a995"
                    }
                    strokeWidth={guide.kind === "safe" ? 0.8 : 0.9}
                    dash={guide.kind === "bleed" ? [5, 6] : guide.kind === "safe" ? [4, 5] : []}
                    opacity={0.85}
                    listening={false}
                  />
                ))
              : null}
            <Line
              ref={verticalGuideRef}
              stroke="#b24f2d"
              strokeWidth={1.4}
              dash={[4, 4]}
              visible={false}
              listening={false}
            />
            <Line
              ref={horizontalGuideRef}
              stroke="#b24f2d"
              strokeWidth={1.4}
              dash={[4, 4]}
              visible={false}
              listening={false}
            />
            {view.kind === "cover" && canvasView.pageRects[1] ? (
              <Rect
                x={canvasView.pageRects[1].x * scale}
                y={canvasView.pageRects[1].y * scale}
                width={canvasView.pageRects[1].width * scale}
                height={canvasView.pageRects[1].height * scale}
                fill="#3a3532"
                opacity={0.14}
                listening={false}
              />
            ) : null}
            {spreadLocked ? (
              <Group listening={false}>
                <Rect
                  x={(canvasView.pageRects[0]?.x ?? 0) * scale}
                  y={0}
                  width={
                    ((canvasView.pageRects.at(-1)?.x ?? 0) +
                      (canvasView.pageRects.at(-1)?.width ?? 0) -
                      (canvasView.pageRects[0]?.x ?? 0)) *
                    scale
                  }
                  height={canvasView.pageHeightMm * scale}
                  fill="#fffaf4"
                  opacity={0.84}
                />
                <KonvaText
                  text={t("spreadLocked")}
                  x={(canvasView.pageRects[0]?.x ?? 0) * scale}
                  y={canvasView.pageHeightMm * scale * 0.42}
                  width={
                    ((canvasView.pageRects.at(-1)?.x ?? 0) +
                      (canvasView.pageRects.at(-1)?.width ?? 0) -
                      (canvasView.pageRects[0]?.x ?? 0)) *
                    scale
                  }
                  align="center"
                  fontSize={14}
                  fontStyle="bold"
                  fill="#6f6863"
                />
              </Group>
            ) : null}
            {endPaperRects.map(({ page, rect }) => (
              <Group key={`endpaper-${page.id}`} listening={false}>
                <Rect
                  x={rect.x * scale}
                  y={rect.y * scale}
                  width={rect.width * scale}
                  height={rect.height * scale}
                  fill="#f7eee4"
                  opacity={0.9}
                />
                <KonvaText
                  text={t("endPaperLocked")}
                  x={rect.x * scale}
                  y={(rect.y + rect.height * 0.43) * scale}
                  width={rect.width * scale}
                  align="center"
                  fontSize={12}
                  fontStyle="bold"
                  fill="#6f6863"
                  wrap="word"
                  padding={8}
                />
              </Group>
            ))}
            {!panActive ? (
              <Transformer
                ref={transformerRef}
                rotateEnabled
                keepRatio={keepRatio}
                shiftBehavior="none"
                flipEnabled={false}
                anchorSize={10}
                anchorCornerRadius={5}
                borderStroke="#b24f2d"
                borderStrokeWidth={1.5}
                anchorStroke="#b24f2d"
                anchorFill="#fffaf4"
                ignoreStroke
                boundBoxFunc={(_oldBox, nextBox) =>
                  nextBox.width < 10 || nextBox.height < 10 ? _oldBox : nextBox
                }
              />
            ) : null}
          </Group>
        </Layer>
      </Stage>
      {!panActive && editingElement && document ? (
        <EditorTextEditor
          key={editingElement.id}
          element={editingElement}
          scale={scale}
          contentX={contentX}
          contentY={contentY}
          pan={pan}
          color={resolveAccent(document, editingElement.accentSlot, editingElement.style.color)}
          caret={textEditCaret}
          onCommit={commitTextEdit}
          onFinish={finishTextEdit}
        />
      ) : null}
      {!panActive && selectedText ? (
        <TextTransformOverlay
          element={selectedText}
          scale={scale}
          contentX={contentX}
          contentY={contentY}
          pan={pan}
          editing={editingTextId === selectedText.id}
          onDraftChange={updateTextDraft}
        />
      ) : null}
      {!panActive && selectedText ? (
        <TextToolbar
          element={selectedText}
          scale={scale}
          contentX={contentX}
          contentY={contentY}
          pan={pan}
          container={size}
          editing={editingTextId === selectedText.id}
        />
      ) : null}
      <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-ink-950/80 px-3 py-1.5 text-[11px] font-medium text-cream shadow-soft">
        {view.kind === "cover"
          ? t("pageStripCover")
          : pageMode
            ? t("pageCounter", { page: activePage + 1, total: spread.pages.length })
            : t("spreadCounter", {
                from: view.index * 2 + 1,
                to: view.index * 2 + spread.pages.length,
              })}
      </div>
      {cropModeId ? (
        <div className="absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-3 rounded-full bg-ink-950/85 px-4 py-2 text-[11px] font-medium text-cream shadow-soft">
          <span>{t("cropHint")}</span>
          <button
            type="button"
            className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-semibold text-ink-950"
            onClick={() => {
              commitCrop();
              setCropModeId(null);
            }}
          >
            {t("cropDone")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
