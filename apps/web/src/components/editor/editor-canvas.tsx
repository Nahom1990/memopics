"use client";

import type Konva from "konva";
import type { KonvaEventObject } from "konva/lib/Node";
import QRCode from "qrcode";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type RefObject,
} from "react";
import {
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text as KonvaText,
  Transformer,
} from "react-konva";

import {
  coverGeometry,
  coverGuides,
  frameDpi,
  interiorGeometry,
  interiorGuides,
  pointsToMm,
  resolveAccent,
  setCropZoom,
  resolveBackgroundColour,
  type Crop,
  type DocumentElement,
  type PhotoFrameElement,
  type QrCodeElement,
  type ShapeElement,
  type PhotoBookDocument,
  type Spread,
  type StickerElement,
  type TextElement,
} from "@photobook/document";
import { patternDataUrl, stickerDataUrl } from "@photobook/layout";
import { defaultProductRules } from "@photobook/projects";
import type { ProjectDetail, ProjectPhoto } from "@/lib/project-client";

import { useCopy } from "@/components/client-copy";

import { canvasFontFamily, canvasFontStyle } from "./editor-fonts";
import { pageIndexForPoint } from "./editor-page-target";
import { useEditorStore } from "./editor-store";
import { EditorTextEditor } from "./editor-text-editor";
import { elementSnapLines, pageSnapLines, snapRect, type SnapTargetLine } from "./snapping";
import { useAdjustedImage } from "./use-adjusted-image";
import { useImage } from "./use-image";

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

function PageBackground({
  spread,
  page,
  scale,
  document,
}: {
  spread: Spread;
  page: { x: number; y: number; width: number; height: number };
  scale: number;
  document: PhotoBookDocument;
}) {
  const background = spread.background;
  const resolved = resolveBackgroundColour(document, background);
  const baseColour =
    background.type === "color" || background.type === "pattern"
      ? (resolved ?? background.color)
      : "#fffaf4";
  const patternUrl =
    background.type === "pattern" ? patternDataUrl(background.patternId, baseColour) : null;
  const { image } = useImage(patternUrl);
  return (
    <>
      <Rect
        x={page.x * scale}
        y={page.y * scale}
        width={page.width * scale}
        height={page.height * scale}
        fill={background.type === "color" ? baseColour : "#fffaf4"}
        opacity={background.type === "color" ? background.opacity : 1}
        listening={false}
      />
      {background.type === "pattern" && image ? (
        <Rect
          x={page.x * scale}
          y={page.y * scale}
          width={page.width * scale}
          height={page.height * scale}
          fillPatternImage={image}
          fillPatternScaleX={background.scale}
          fillPatternScaleY={background.scale}
          opacity={background.opacity}
          listening={false}
        />
      ) : null}
    </>
  );
}

function useQrCode(value: string, foreground: string, background: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: 512,
      color: { dark: foreground, light: background },
    })
      .then((next) => {
        if (active) setUrl(next);
      })
      .catch(() => {
        if (active) setUrl(null);
      });
    return () => {
      active = false;
    };
  }, [value, foreground, background]);
  return url;
}

function pointerShift(event: PointerEvent): boolean {
  return "shiftKey" in event.evt && Boolean((event.evt as MouseEvent).shiftKey);
}

function frameImageGeometry(element: PhotoFrameElement, image: HTMLImageElement, scale: number) {
  const frameWidth = element.w * scale;
  const frameHeight = element.h * scale;
  const imageScale = Math.max(frameWidth / image.naturalWidth, frameHeight / image.naturalHeight);
  const zoom = Math.max(1, element.crop.zoom);
  let width = image.naturalWidth * imageScale * zoom;
  let height = image.naturalHeight * imageScale * zoom;
  const radians = (Math.min(15, Math.max(-15, element.crop.straighten ?? 0)) * Math.PI) / 180;
  if (Math.abs(radians) > 0.0001) {
    const cos = Math.abs(Math.cos(radians));
    const sin = Math.abs(Math.sin(radians));
    const extra = Math.max(
      1,
      frameWidth / Math.max(1, width * cos + height * sin),
      frameHeight / Math.max(1, width * sin + height * cos),
    );
    width *= extra;
    height *= extra;
  }
  return {
    width,
    height,
    x: -(width - frameWidth) * element.crop.x,
    y: -(height - frameHeight) * element.crop.y,
    frameWidth,
    frameHeight,
  };
}

function dpiColour(badge: "green" | "amber" | "red"): string {
  if (badge === "green") return "#2f7d5b";
  if (badge === "amber") return "#b7791f";
  return "#b23b2f";
}

function dpiMessage(badge: "green" | "amber" | "red"): string {
  if (badge === "green") return "Sharp enough to print at this size.";
  if (badge === "amber") return "A little soft at this size. It will print, but not tack-sharp.";
  return "Too low for this size. Make the photo smaller or choose a larger one.";
}

function PhotoFrameNode({
  element,
  scale,
  photo,
  onPointerDown,
  onDragStart,
  onDragMove,
  onDragEnd,
  onEnterCrop,
  register,
  draggable,
  cropping,
  lowQuality,
}: {
  element: PhotoFrameElement;
  scale: number;
  photo: ProjectPhoto | undefined;
  onPointerDown: (event: PointerEvent) => void;
  onDragStart: (event: CanvasDragEvent) => void;
  onDragMove: (event: CanvasDragEvent) => void;
  onDragEnd: (event: CanvasDragEvent) => void;
  onEnterCrop: () => void;
  register: (node: Konva.Group | null) => void;
  draggable: boolean;
  cropping: boolean;
  lowQuality: boolean;
}) {
  const url = photo?.previewUrl ?? photo?.thumbUrl ?? null;
  const t = useCopy("editor");
  const frameWidth = element.w * scale;
  const frameHeight = element.h * scale;
  const deviceRatio = typeof window === "undefined" ? 1 : Math.min(2, window.devicePixelRatio || 1);
  const compact = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  const edgeCap = compact ? 1100 : 1800;
  const desiredEdge = Math.min(
    edgeCap,
    Math.max(
      160,
      Math.max(frameWidth, frameHeight) * deviceRatio * (lowQuality ? (compact ? 0.5 : 0.65) : 1.5),
    ),
  );
  const { image, canvas, error } = useAdjustedImage(url, element.adjustments, {
    maxEdge: desiredEdge,
    quality: lowQuality ? "low" : "full",
  });
  const [showDpiHelp, setShowDpiHelp] = useState(false);
  const geometry = image ? frameImageGeometry(element, image, scale) : null;
  const borderWidth = element.border.widthMm * scale;
  const dpi =
    photo?.width && photo.height
      ? frameDpi({
          widthPx: photo.width,
          heightPx: photo.height,
          frameWidthMm: element.w,
          frameHeightMm: element.h,
          crop: element.crop,
          good: defaultProductRules.dpi.good,
          caution: defaultProductRules.dpi.caution,
        })
      : null;
  const badgeText = dpi ? `${dpi.dpi} DPI` : "";
  const badgeWidth = Math.max(38, badgeText.length * 5.6 + 12);

  return (
    <Group
      ref={register}
      x={element.x * scale}
      y={element.y * scale}
      rotation={element.rotation}
      opacity={element.opacity}
      draggable={draggable}
      onMouseDown={onPointerDown}
      onTouchStart={onPointerDown}
      onDblClick={onEnterCrop}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
    >
      {element.shadow ? (
        <Rect
          width={frameWidth}
          height={frameHeight}
          fill="#fffaf4"
          shadowColor="#1f1a17"
          shadowBlur={10}
          shadowOpacity={0.24}
          shadowOffsetY={4}
          listening={false}
        />
      ) : null}
      <Group clipX={0} clipY={0} clipWidth={frameWidth} clipHeight={frameHeight}>
        {geometry && image ? (
          <Group
            x={frameWidth / 2}
            y={frameHeight / 2}
            rotation={element.crop.straighten ?? 0}
            scaleX={element.crop.flipX ? -1 : 1}
            scaleY={element.crop.flipY ? -1 : 1}
          >
            <KonvaImage
              image={canvas ?? image}
              x={geometry.x - frameWidth / 2}
              y={geometry.y - frameHeight / 2}
              width={geometry.width}
              height={geometry.height}
              listening={false}
            />
          </Group>
        ) : (
          <>
            <Rect
              width={frameWidth}
              height={frameHeight}
              fill={error ? "#f2e4db" : "#e9ddce"}
              listening={false}
            />
            <KonvaText
              text={photo ? t("photoUnavailable") : t("dropPhoto")}
              width={frameWidth}
              height={frameHeight}
              align="center"
              verticalAlign="middle"
              fontSize={Math.max(10, Math.min(16, frameHeight / 8))}
              fill="#6f6863"
              listening={false}
            />
          </>
        )}
      </Group>
      {borderWidth > 0 ? (
        <Rect
          width={frameWidth}
          height={frameHeight}
          stroke={element.border.color}
          strokeWidth={borderWidth}
          listening={false}
        />
      ) : null}
      {cropping ? (
        <Group listening={false}>
          <Rect
            width={frameWidth}
            height={frameHeight}
            stroke="#fffaf4"
            strokeWidth={1.5}
            dash={[6, 4]}
            shadowColor="#1f1a17"
            shadowBlur={3}
            shadowOpacity={0.5}
          />
          {[1, 2].map((step) => (
            <Line
              key={`crop-v-${step}`}
              points={[(frameWidth * step) / 3, 0, (frameWidth * step) / 3, frameHeight]}
              stroke="#fffaf4"
              strokeWidth={0.7}
              opacity={0.7}
            />
          ))}
          {[1, 2].map((step) => (
            <Line
              key={`crop-h-${step}`}
              points={[0, (frameHeight * step) / 3, frameWidth, (frameHeight * step) / 3]}
              stroke="#fffaf4"
              strokeWidth={0.7}
              opacity={0.7}
            />
          ))}
        </Group>
      ) : null}
      {dpi ? (
        <Group
          x={Math.max(2, frameWidth - badgeWidth - 4)}
          y={4}
          onMouseEnter={() => setShowDpiHelp(true)}
          onMouseLeave={() => setShowDpiHelp(false)}
          onTouchStart={() => setShowDpiHelp((value) => !value)}
        >
          <Rect
            width={badgeWidth}
            height={16}
            fill="#fffaf4"
            opacity={0.94}
            cornerRadius={8}
            stroke={dpiColour(dpi.badge)}
            strokeWidth={1}
          />
          <KonvaText
            text={badgeText}
            width={badgeWidth}
            height={16}
            align="center"
            verticalAlign="middle"
            fontSize={9}
            fontStyle="bold"
            fill={dpiColour(dpi.badge)}
          />
          {showDpiHelp ? (
            <Group y={20}>
              <Rect
                width={Math.min(190, Math.max(120, frameWidth - 8))}
                height={34}
                fill="#1f1a17"
                opacity={0.9}
                cornerRadius={6}
              />
              <KonvaText
                text={`${dpiMessage(dpi.badge)} ${dpi.dpi} DPI at this print size.`}
                x={6}
                y={4}
                width={Math.min(190, Math.max(120, frameWidth - 8)) - 12}
                height={26}
                fontSize={8}
                fill="#fffaf4"
                wrap="word"
              />
            </Group>
          ) : null}
        </Group>
      ) : null}
      <Rect width={frameWidth} height={frameHeight} fill="rgba(0,0,0,0.001)" />
    </Group>
  );
}

function StickerNode({
  element,
  scale,
  onPointerDown,
  onDragStart,
  onDragMove,
  onDragEnd,
  register,
  draggable,
}: {
  element: StickerElement;
  scale: number;
  onPointerDown: (event: PointerEvent) => void;
  onDragStart: (event: CanvasDragEvent) => void;
  onDragMove: (event: CanvasDragEvent) => void;
  onDragEnd: (event: CanvasDragEvent) => void;
  register: (node: Konva.Group | null) => void;
  draggable: boolean;
}) {
  const url = stickerDataUrl(element.assetId, element.tint);
  const { image, error } = useImage(url);
  const width = element.w * scale;
  const height = element.h * scale;
  return (
    <Group
      ref={register}
      x={element.x * scale}
      y={element.y * scale}
      rotation={element.rotation}
      opacity={element.opacity}
      draggable={draggable}
      onMouseDown={onPointerDown}
      onTouchStart={onPointerDown}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
    >
      {image ? (
        <KonvaImage image={image} width={width} height={height} listening={false} />
      ) : (
        <Rect
          width={width}
          height={height}
          fill={error ? "#f2e4db" : "#f5e8dd"}
          stroke="#b24f2d"
          dash={[5, 4]}
          listening={false}
        />
      )}
      <Rect width={width} height={height} fill="rgba(0,0,0,0.001)" />
    </Group>
  );
}

function QrCodeNode({
  element,
  scale,
  onPointerDown,
  onDragStart,
  onDragMove,
  onDragEnd,
  register,
  draggable,
}: {
  element: QrCodeElement;
  scale: number;
  onPointerDown: (event: PointerEvent) => void;
  onDragStart: (event: CanvasDragEvent) => void;
  onDragMove: (event: CanvasDragEvent) => void;
  onDragEnd: (event: CanvasDragEvent) => void;
  register: (node: Konva.Group | null) => void;
  draggable: boolean;
}) {
  const url = useQrCode(element.url, element.foreground, element.background);
  const { image } = useImage(url);
  const width = element.w * scale;
  const height = element.h * scale;
  return (
    <Group
      ref={register}
      x={element.x * scale}
      y={element.y * scale}
      rotation={element.rotation}
      opacity={element.opacity}
      draggable={draggable}
      onMouseDown={onPointerDown}
      onTouchStart={onPointerDown}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
    >
      <Rect width={width} height={height} fill={element.background} listening={false} />
      {image ? (
        <KonvaImage image={image} width={width} height={height} listening={false} />
      ) : (
        <Rect
          width={width}
          height={height}
          stroke={element.foreground}
          dash={[4, 4]}
          listening={false}
        />
      )}
      <Rect width={width} height={height} fill="rgba(0,0,0,0.001)" />
    </Group>
  );
}

function TextNode({
  element,
  scale,
  onPointerDown,
  onEnterEdit,
  onDragStart,
  onDragMove,
  onDragEnd,
  register,
  draggable,
  editing,
  color,
}: {
  element: TextElement;
  scale: number;
  onPointerDown: (event: PointerEvent) => void;
  onEnterEdit: (event: { clientX: number; clientY: number }) => void;
  onDragStart: (event: CanvasDragEvent) => void;
  onDragMove: (event: CanvasDragEvent) => void;
  onDragEnd: (event: CanvasDragEvent) => void;
  register: (node: Konva.Group | null) => void;
  draggable: boolean;
  editing: boolean;
  color: string;
}) {
  return (
    <Group
      ref={register}
      x={element.x * scale}
      y={element.y * scale}
      rotation={element.rotation}
      opacity={element.opacity}
      draggable={draggable}
      onMouseDown={onPointerDown}
      onTouchStart={onPointerDown}
      onDblClick={(event) => {
        event.cancelBubble = true;
        onEnterEdit({ clientX: event.evt.clientX, clientY: event.evt.clientY });
      }}
      onDblTap={(event) => {
        event.cancelBubble = true;
        const touch = event.evt.changedTouches[0] ?? event.evt.touches[0];
        onEnterEdit(
          touch ? { clientX: touch.clientX, clientY: touch.clientY } : { clientX: 0, clientY: 0 },
        );
      }}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
    >
      <KonvaText
        text={element.content}
        width={element.w * scale}
        height={element.h * scale}
        fontSize={pointsToMm(element.style.fontSizePt) * scale}
        fontFamily={canvasFontFamily(element.style.fontFamily, element.style.fontFallbackFamily)}
        fontStyle={canvasFontStyle(element.style)}
        fill={color}
        align={element.style.align}
        verticalAlign={element.style.verticalAlign}
        lineHeight={element.style.lineHeight}
        letterSpacing={pointsToMm(element.style.letterSpacingPt) * scale}
        shadowColor="#1f1a17"
        shadowBlur={element.style.shadow ? 4 : 0}
        shadowOpacity={element.style.shadow ? 0.24 : 0}
        shadowOffsetY={element.style.shadow ? 1 : 0}
        wrap="word"
        listening={false}
        visible={!editing}
      />
      <Rect width={element.w * scale} height={element.h * scale} fill="rgba(0,0,0,0.001)" />
    </Group>
  );
}

function ShapeNode({
  element,
  scale,
  onPointerDown,
  onDragStart,
  onDragMove,
  onDragEnd,
  register,
  draggable,
  fill,
}: {
  element: ShapeElement;
  scale: number;
  onPointerDown: (event: PointerEvent) => void;
  onDragStart: (event: CanvasDragEvent) => void;
  onDragMove: (event: CanvasDragEvent) => void;
  onDragEnd: (event: CanvasDragEvent) => void;
  register: (node: Konva.Group | null) => void;
  draggable: boolean;
  fill: string;
}) {
  const width = element.w * scale;
  const height = element.h * scale;
  return (
    <Group
      ref={register}
      x={element.x * scale}
      y={element.y * scale}
      rotation={element.rotation}
      opacity={element.opacity}
      draggable={draggable}
      onMouseDown={onPointerDown}
      onTouchStart={onPointerDown}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
    >
      {element.shape === "rectangle" ? (
        <Rect
          width={width}
          height={height}
          fill={fill}
          stroke={element.stroke}
          strokeWidth={element.strokeWidthMm * scale}
          cornerRadius={element.radiusMm * scale}
          listening={false}
        />
      ) : null}
      {element.shape === "ellipse" ? (
        <Ellipse
          x={width / 2}
          y={height / 2}
          radiusX={width / 2}
          radiusY={height / 2}
          fill={fill}
          stroke={element.stroke}
          strokeWidth={element.strokeWidthMm * scale}
          listening={false}
        />
      ) : null}
      {element.shape === "line" ? (
        <Line
          points={[0, height / 2, width, height / 2]}
          stroke={element.stroke}
          strokeWidth={Math.max(1, element.strokeWidthMm * scale)}
          listening={false}
        />
      ) : null}
      <Rect width={width} height={height} fill="rgba(0,0,0,0.001)" />
    </Group>
  );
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

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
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
  const pan = panState.key === viewKey ? panState : { key: viewKey, x: 0, y: 0 };
  const updatePan = (next: { x: number; y: number }) => setPanState({ key: viewKey, ...next });
  const [spacePressed, setSpacePressed] = useState(false);
  const [middlePressed, setMiddlePressed] = useState(false);
  const [cropModeId, setCropModeId] = useState<string | null>(null);
  const [cropPreview, setCropPreview] = useState<{ elementId: string; crop: Crop } | null>(null);
  const cropDragRef = useRef<{
    elementId: string;
    elementW: number;
    elementH: number;
    startClientX: number;
    startClientY: number;
    crop: Crop;
  } | null>(null);
  const cropCommitRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const photos = useMemo(
    () => new Map(project.photos.map((photo) => [photo.id, photo])),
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

  const scale = useMemo(() => {
    if (!canvasView) return 1;
    const fit = Math.min(
      (size.width - 88) / canvasView.viewWidthMm,
      (size.height - 88) / canvasView.viewHeightMm,
    );
    return Math.max(0.15, fit * zoom);
  }, [canvasView, size, zoom]);

  const offset = useMemo(() => {
    if (!canvasView) return { x: 0, y: 0 };
    return {
      x: (size.width - canvasView.viewWidthMm * scale) / 2,
      y: (size.height - canvasView.viewHeightMm * scale) / 2,
    };
  }, [canvasView, size, scale]);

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
      cropDragRef.current = null;
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (cropCommitRef.current) clearTimeout(cropCommitRef.current);
    };
  }, []);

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

  function registerNode(id: string) {
    return (node: Konva.Group | null) => {
      if (node) nodeRefs.current.set(id, node);
      else nodeRefs.current.delete(id);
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
    cropDragRef.current = {
      elementId: element.id,
      elementW: element.w,
      elementH: element.h,
      startClientX: mouse.clientX,
      startClientY: mouse.clientY,
      crop: cropPreview?.elementId === element.id ? cropPreview.crop : element.crop,
    };
    setCropPreview({
      elementId: element.id,
      crop: cropPreview?.elementId === element.id ? cropPreview.crop : element.crop,
    });
  }

  function handleCropMove(event: KonvaEventObject<MouseEvent>) {
    const drag = cropDragRef.current;
    if (!drag) return;
    const dxMm = (event.evt.clientX - drag.startClientX) / scale;
    const dyMm = (event.evt.clientY - drag.startClientY) / scale;
    setCropPreview({
      elementId: drag.elementId,
      crop: {
        ...drag.crop,
        x: Math.max(0, Math.min(1, drag.crop.x - dxMm / Math.max(1, drag.elementW))),
        y: Math.max(0, Math.min(1, drag.crop.y - dyMm / Math.max(1, drag.elementH))),
      },
    });
  }

  function commitCrop() {
    const preview = cropPreview;
    if (!preview) return;
    updatePhoto(preview.elementId, { crop: preview.crop });
    setCropPreview(null);
    cropDragRef.current = null;
  }

  function scheduleCropCommit(next: { elementId: string; crop: Crop }) {
    setCropPreview(next);
    if (cropCommitRef.current) clearTimeout(cropCommitRef.current);
    cropCommitRef.current = setTimeout(() => {
      updatePhoto(next.elementId, { crop: next.crop });
      setCropPreview(null);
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
    event.cancelBubble = true;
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
    if (!canvasView || !spread) return;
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
      return [
        {
          elementId: id,
          x: node.x() / scale,
          y: node.y() / scale,
          w: Math.max(4, element.w * scaleX),
          h: Math.max(4, element.h * scaleY),
          rotation: node.rotation(),
        },
      ];
    });
    if (entries.length > 0) execute({ type: "set-elements-rect", elements: entries });
  }

  function handleWheel(event: KonvaEventObject<WheelEvent>) {
    event.evt.preventDefault();
    if (cropModeId && spread) {
      const element = spread.elements.find(
        (entry): entry is PhotoFrameElement =>
          entry.type === "photo-frame" && entry.id === cropModeId,
      );
      if (element) {
        const current = cropPreview?.elementId === cropModeId ? cropPreview.crop : element.crop;
        const nextZoom = Math.max(0.5, Math.min(4, current.zoom * (1 - event.evt.deltaY * 0.0015)));
        scheduleCropCommit({
          elementId: cropModeId,
          crop: { ...current, zoom: nextZoom },
        });
        return;
      }
    }
    if (event.evt.ctrlKey || event.evt.metaKey) {
      const next = zoom * (1 - event.evt.deltaY * 0.0015);
      useEditorStore.getState().setZoom(next);
      return;
    }
    updatePan({
      x: pan.x - event.evt.deltaX,
      y: pan.y - event.evt.deltaY,
    });
  }

  function handleTouchStart(event: KonvaEventObject<TouchEvent>) {
    const touches = event.evt.touches;
    if (touches.length !== 2) return;
    const [first, second] = [touches[0], touches[1]];
    if (!first || !second) return;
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
      panX: pan.x,
      panY: pan.y,
      ...(cropTarget
        ? {
            crop: cropPreview?.elementId === cropTarget.id ? cropPreview.crop : cropTarget.crop,
            elementId: cropTarget.id,
          }
        : {}),
    };
  }

  function handleTouchMove(event: KonvaEventObject<TouchEvent>) {
    const pinch = pinchRef.current;
    const touches = event.evt.touches;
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
    useEditorStore.getState().setZoom(pinch.zoom * (distance / pinch.distance));
    updatePan({
      x: pinch.panX + (centerX - pinch.centerX),
      y: pinch.panY + (centerY - pinch.centerY),
    });
  }

  function handleTouchEnd(event: KonvaEventObject<TouchEvent>) {
    if (event.evt.touches.length < 2) pinchRef.current = null;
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
    selectedElements.every((element) => element.type === "photo-frame");

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full touch-none overflow-hidden"
      role="application"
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
        Press delete to remove, Control or Command D to duplicate, Control or Command C and V to
        copy and paste. Hold space and drag to pan; pinch to zoom.
      </p>
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={pan.x}
        y={pan.y}
        draggable={spacePressed || middlePressed}
        onWheel={handleWheel}
        onMouseMove={handleCropMove}
        onTouchStart={(event) => {
          handleTouchStart(event);
          if (event.target === event.target.getStage()) focusPageAtPointer();
        }}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onDragEnd={(event) => {
          if (event.target === stageRef.current) {
            updatePan({ x: event.target.x(), y: event.target.y() });
          }
        }}
        onTransformEnd={() => handleTransformEnd()}
        onMouseDown={(event) => {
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
          handleCropEnd();
        }}
        onMouseLeave={() => {
          setMiddlePressed(false);
          handleCropEnd();
        }}
      >
        <Layer>
          <Group x={contentX} y={contentY}>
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
            {canvasView.pageRects.map((page, index) => (
              <Group key={`page-${index}-${page.x}-${page.y}`}>
                <PageBackground spread={spread} page={page} scale={scale} document={document} />
                <Rect
                  x={page.x * scale}
                  y={page.y * scale}
                  width={page.width * scale}
                  height={page.height * scale}
                  stroke="#d6c7b6"
                  strokeWidth={0.8}
                  listening={false}
                />
              </Group>
            ))}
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

            {visibleElements
              .slice()
              .sort((a, b) => a.z - b.z)
              .map((element) => {
                const rendered =
                  element.type === "photo-frame"
                    ? {
                        ...element,
                        crop:
                          cropPreview?.elementId === element.id
                            ? cropPreview.crop
                            : cropDraft?.elementId === element.id
                              ? cropDraft.crop
                              : element.crop,
                        adjustments: adjustmentPreview?.elementIds.includes(element.id)
                          ? {
                              ...element.adjustments,
                              ...adjustmentPreview.adjustments,
                            }
                          : element.adjustments,
                      }
                    : element;
                const common = {
                  scale,
                  onPointerDown: (event: PointerEvent) => handlePointerDown(element, event),
                  onDragStart: (event: CanvasDragEvent) => handleDragStart(element, event),
                  onDragMove: (event: CanvasDragEvent) => handleDragMove(element, event),
                  onDragEnd: (event: CanvasDragEvent) => handleDragEnd(element, event),
                  register: registerNode(element.id),
                  draggable:
                    !element.locked &&
                    !spreadLocked &&
                    !elementOnEndPaper(element) &&
                    !spacePressed &&
                    !middlePressed &&
                    cropModeId !== element.id,
                };
                if (rendered.type === "photo-frame") {
                  return (
                    <PhotoFrameNode
                      key={rendered.id}
                      element={rendered}
                      photo={rendered.photoId ? photos.get(rendered.photoId) : undefined}
                      onEnterCrop={() => beginCrop(rendered)}
                      cropping={cropModeId === rendered.id}
                      lowQuality={lowQuality}
                      {...common}
                    />
                  );
                }
                if (rendered.type === "text") {
                  return (
                    <TextNode
                      key={rendered.id}
                      element={rendered}
                      color={resolveAccent(document, rendered.accentSlot, rendered.style.color)}
                      editing={editingTextId === rendered.id}
                      onEnterEdit={(point) => beginTextEditing(rendered.id, point)}
                      {...common}
                    />
                  );
                }
                if (rendered.type === "shape") {
                  return (
                    <ShapeNode
                      key={rendered.id}
                      element={rendered}
                      fill={resolveAccent(document, rendered.accentSlot, rendered.fill)}
                      {...common}
                    />
                  );
                }
                if (rendered.type === "sticker") {
                  return <StickerNode key={rendered.id} element={rendered} {...common} />;
                }
                if (rendered.type === "qr-code") {
                  return <QrCodeNode key={rendered.id} element={rendered} {...common} />;
                }
                return null;
              })}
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
          </Group>
        </Layer>
      </Stage>
      {editingElement && document ? (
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
