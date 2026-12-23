"use client";

import type Konva from "konva";
import type { KonvaEventObject } from "konva/lib/Node";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { Ellipse, Group, Image as KonvaImage, Line, Rect, Text as KonvaText } from "react-konva";

import {
  frameDpi,
  frameImageGeometry,
  interiorGeometry,
  pagesPerSpread,
  pointsToMm,
  resolveAccent,
  resolveBackgroundColour,
  type Background,
  type Crop,
  type DocumentElement,
  type PhotoBookDocument,
  type PhotoFrameElement,
  type PhotoAdjustments,
  type QrCodeElement,
  type RectMm,
  type ShapeElement,
  type Spread,
  type StickerElement,
  type TextElement,
} from "@photobook/document";
import { patternDataUrl, stickerDataUrl } from "@photobook/layout";
import { getProductRules } from "@photobook/projects";

import { useCopy } from "@/components/client-copy";

import { canvasFontFamily, canvasFontStyle } from "./editor-fonts";
import { useAdjustedImage } from "./use-adjusted-image";
import { useImage } from "./use-image";

export type ScenePointerEvent = KonvaEventObject<Event>;
export type SceneDragEvent = KonvaEventObject<globalThis.DragEvent>;

export interface ScenePhoto {
  previewUrl?: string | null;
  thumbUrl?: string | null;
  widthPx?: number | null;
  heightPx?: number | null;
}

export interface SceneHandlers {
  onPointerDown?: (element: DocumentElement, event: ScenePointerEvent) => void;
  onDragStart?: (element: DocumentElement, event: SceneDragEvent) => void;
  onDragMove?: (element: DocumentElement, event: SceneDragEvent) => void;
  onDragEnd?: (element: DocumentElement, event: SceneDragEvent) => void;
  onEnterCrop?: (element: PhotoFrameElement) => void;
  onEnterEdit?: (element: TextElement, point: { clientX: number; clientY: number }) => void;
  register?: (elementId: string, node: Konva.Group | null) => void;
  draggable?: (element: DocumentElement) => boolean;
  /** Editor-only measurement hook. Preview never receives handlers. */
  onAutoGrow?: (element: TextElement, heightMm: number) => void;
}

export interface SceneChrome {
  dpiBadges?: boolean;
  cropModeId?: string | null;
  editingTextId?: string | null;
  lowQuality?: boolean;
  gutterGuide?: boolean;
  selectedIds?: Set<string>;
  overflowLabel?: string;
}

export interface SceneTextOverride {
  elementId: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rotation?: number;
  fontSizePt?: number;
}

export interface ScenePhotoOverrides {
  crop?: { elementId: string; crop: Crop } | null;
  adjustments?: { elementIds: string[]; adjustments: Partial<PhotoAdjustments> } | null;
  /** Live text geometry while a DOM grip is being dragged. */
  text?: SceneTextOverride | null;
}

export interface SceneProps {
  document: PhotoBookDocument;
  spread: Spread;
  scale: number;
  pageRects: Array<{ x: number; y: number; width: number; height: number }>;
  photos: Map<string, ScenePhoto>;
  handlers?: SceneHandlers;
  chrome?: SceneChrome;
  overrides?: ScenePhotoOverrides;
  visibleElementIds?: Set<string> | null;
  showPageBorder?: boolean;
  /** Outer printable clip in document millimetres. */
  clipRect?: RectMm | null;
}

const coverZones = ["back", "spine", "front"] as const;

function coverZoneBackground(spread: Spread, index: number): Background {
  const zone = coverZones[index];
  if (!zone) return spread.background;
  return spread.coverBackgrounds?.[zone] ?? spread.background;
}

function PageBackground({
  background,
  page,
  scale,
  document,
}: {
  background: Background;
  page: { x: number; y: number; width: number; height: number };
  scale: number;
  document: PhotoBookDocument;
}) {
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

function pointerShift(event: ScenePointerEvent): boolean {
  return "shiftKey" in event.evt && Boolean((event.evt as MouseEvent).shiftKey);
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

/**
 * Konva wraps on spaces, dashes and CJK characters. Ethiopic word separators
 * need an explicit break opportunity; the separator itself stays visible.
 * Preview and the Phase 7 renderer use the same rule (documented in
 * docs/phase-7-renderer-contract.md).
 */
export function canvasTextContent(content: string): string {
  return content.replace(/([\u1361-\u1368])(?=\S)/g, "$1 ");
}

function PhotoFrameNode({
  element,
  scale,
  photo,
  handlers,
  chrome,
}: {
  element: PhotoFrameElement;
  scale: number;
  photo: ScenePhoto | undefined;
  handlers: SceneHandlers | undefined;
  chrome: SceneChrome | undefined;
}) {
  const url = photo?.previewUrl ?? photo?.thumbUrl ?? null;
  const t = useCopy("editor");
  const interactive = Boolean(handlers?.onPointerDown);
  const frameWidth = element.w * scale;
  const frameHeight = element.h * scale;
  const deviceRatio = typeof window === "undefined" ? 1 : Math.min(2, window.devicePixelRatio || 1);
  const compact = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  const edgeCap = compact ? 1100 : 1800;
  const lowQuality = chrome?.lowQuality ?? false;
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
  const geometry = image
    ? frameImageGeometry({
        imageWidthPx: image.naturalWidth,
        imageHeightPx: image.naturalHeight,
        frameWidth: element.w,
        frameHeight: element.h,
        crop: element.crop,
      })
    : null;
  const borderWidth = element.border.widthMm * scale;
  const dpi =
    photo?.widthPx && photo.heightPx
      ? frameDpi({
          widthPx: photo.widthPx,
          heightPx: photo.heightPx,
          frameWidthMm: element.w,
          frameHeightMm: element.h,
          crop: element.crop,
          good: getProductRules().dpi.good,
          caution: getProductRules().dpi.caution,
        })
      : null;
  const badgeText = dpi ? `${dpi.dpi} DPI` : "";
  const badgeWidth = Math.max(38, badgeText.length * 5.6 + 12);
  const cropping = chrome?.cropModeId === element.id;
  const showBadge = Boolean(dpi) && chrome?.dpiBadges !== false;

  return (
    <Group
      id={element.id}
      ref={(node) => {
        handlers?.register?.(element.id, node);
      }}
      x={element.x * scale}
      y={element.y * scale}
      rotation={element.rotation}
      opacity={element.opacity}
      draggable={interactive && (handlers?.draggable?.(element) ?? true)}
      onMouseDown={(event) => handlers?.onPointerDown?.(element, event)}
      onTouchStart={(event) => handlers?.onPointerDown?.(element, event)}
      onDblClick={() => handlers?.onEnterCrop?.(element)}
      onDragStart={(event) => handlers?.onDragStart?.(element, event)}
      onDragMove={(event) => handlers?.onDragMove?.(element, event)}
      onDragEnd={(event) => handlers?.onDragEnd?.(element, event)}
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
            x={frameWidth / 2 + geometry.offsetX * scale}
            y={frameHeight / 2 + geometry.offsetY * scale}
            rotation={element.crop.straighten ?? 0}
          >
            <Group scaleX={element.crop.flipX ? -1 : 1} scaleY={element.crop.flipY ? -1 : 1}>
              <KonvaImage
                image={canvas ?? image}
                x={geometry.imageX * scale}
                y={geometry.imageY * scale}
                width={geometry.imageWidth * scale}
                height={geometry.imageHeight * scale}
                listening={false}
              />
            </Group>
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
      {showBadge && dpi ? (
        <Group
          name="dpi-badge"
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
      {interactive ? (
        <Rect width={frameWidth} height={frameHeight} fill="rgba(0,0,0,0.001)" />
      ) : null}
    </Group>
  );
}

function StickerNode({
  element,
  scale,
  handlers,
}: {
  element: StickerElement;
  scale: number;
  handlers: SceneHandlers | undefined;
}) {
  const url = stickerDataUrl(element.assetId, element.tint);
  const { image, error } = useImage(url);
  const width = element.w * scale;
  const height = element.h * scale;
  const interactive = Boolean(handlers?.onPointerDown);
  return (
    <Group
      id={element.id}
      ref={(node) => {
        handlers?.register?.(element.id, node);
      }}
      x={element.x * scale}
      y={element.y * scale}
      rotation={element.rotation}
      opacity={element.opacity}
      draggable={interactive && (handlers?.draggable?.(element) ?? true)}
      onMouseDown={(event) => handlers?.onPointerDown?.(element, event)}
      onTouchStart={(event) => handlers?.onPointerDown?.(element, event)}
      onDragStart={(event) => handlers?.onDragStart?.(element, event)}
      onDragMove={(event) => handlers?.onDragMove?.(element, event)}
      onDragEnd={(event) => handlers?.onDragEnd?.(element, event)}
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
    </Group>
  );
}

function QrCodeNode({
  element,
  scale,
  handlers,
}: {
  element: QrCodeElement;
  scale: number;
  handlers: SceneHandlers | undefined;
}) {
  const url = useQrCode(element.url, element.foreground, element.background);
  const { image } = useImage(url);
  const width = element.w * scale;
  const height = element.h * scale;
  const interactive = Boolean(handlers?.onPointerDown);
  return (
    <Group
      id={element.id}
      ref={(node) => {
        handlers?.register?.(element.id, node);
      }}
      x={element.x * scale}
      y={element.y * scale}
      rotation={element.rotation}
      opacity={element.opacity}
      draggable={interactive && (handlers?.draggable?.(element) ?? true)}
      onMouseDown={(event) => handlers?.onPointerDown?.(element, event)}
      onTouchStart={(event) => handlers?.onPointerDown?.(element, event)}
      onDragStart={(event) => handlers?.onDragStart?.(element, event)}
      onDragMove={(event) => handlers?.onDragMove?.(element, event)}
      onDragEnd={(event) => handlers?.onDragEnd?.(element, event)}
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
      {interactive ? <Rect width={width} height={height} fill="rgba(0,0,0,0.001)" /> : null}
    </Group>
  );
}

function TextNode({
  element,
  scale,
  handlers,
  chrome,
  color,
}: {
  element: TextElement;
  scale: number;
  handlers: SceneHandlers | undefined;
  chrome: SceneChrome | undefined;
  color: string;
}) {
  const interactive = Boolean(handlers?.onPointerDown);
  const onAutoGrow = handlers?.onAutoGrow;
  const selected = chrome?.selectedIds?.has(element.id) ?? false;
  const [hovered, setHovered] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const [overflowHover, setOverflowHover] = useState(false);
  const measureRef = useRef<Konva.Text>(null);
  const width = element.w * scale;
  const height = element.h * scale;
  const text = canvasTextContent(element.content);
  const fontFamily = canvasFontFamily(element.style.fontFamily, element.style.fontFallbackFamily);
  const fontStyle = canvasFontStyle(element.style);
  const fontSize = pointsToMm(element.style.fontSizePt) * scale;
  const letterSpacing = pointsToMm(element.style.letterSpacingPt) * scale;

  useEffect(() => {
    if (!interactive) return;
    let frame = 0;
    const measure = () => {
      const node = measureRef.current;
      if (!node) return;
      const naturalHeightMm = node.height() / scale;
      if (!Number.isFinite(naturalHeightMm) || naturalHeightMm < 1) return;
      const clipped = naturalHeightMm > element.h + 0.35;
      setOverflow(clipped && !element.style.autoFit);
      if (
        clipped &&
        element.style.autoFit &&
        onAutoGrow &&
        Math.abs(naturalHeightMm - element.h) > 0.35
      ) {
        onAutoGrow(element, naturalHeightMm);
      }
    };
    measure();
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [
    element,
    element.content,
    element.h,
    element.style.autoFit,
    element.style.fontFamily,
    element.style.fontFallbackFamily,
    element.style.fontSizePt,
    element.style.italic,
    element.style.lineHeight,
    element.style.letterSpacingPt,
    element.style.weight,
    onAutoGrow,
    interactive,
    scale,
  ]);

  return (
    <Group
      id={element.id}
      ref={(node) => {
        handlers?.register?.(element.id, node);
      }}
      x={element.x * scale}
      y={element.y * scale}
      rotation={element.rotation}
      opacity={element.opacity}
      draggable={interactive && (handlers?.draggable?.(element) ?? true)}
      onMouseDown={(event) => handlers?.onPointerDown?.(element, event)}
      onTouchStart={(event) => handlers?.onPointerDown?.(element, event)}
      onMouseEnter={() => interactive && !selected && setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onDblClick={(event) => {
        if (!handlers?.onEnterEdit) return;
        event.cancelBubble = true;
        handlers.onEnterEdit(element, {
          clientX: event.evt.clientX,
          clientY: event.evt.clientY,
        });
      }}
      onDblTap={(event) => {
        if (!handlers?.onEnterEdit) return;
        event.cancelBubble = true;
        const touch = event.evt.changedTouches[0] ?? event.evt.touches[0];
        handlers.onEnterEdit(element, {
          clientX: touch?.clientX ?? 0,
          clientY: touch?.clientY ?? 0,
        });
      }}
      onDragStart={(event) => handlers?.onDragStart?.(element, event)}
      onDragMove={(event) => handlers?.onDragMove?.(element, event)}
      onDragEnd={(event) => handlers?.onDragEnd?.(element, event)}
    >
      <KonvaText
        text={text}
        width={width}
        height={height}
        fontSize={fontSize}
        fontFamily={fontFamily}
        fontStyle={fontStyle}
        fill={color}
        align={element.style.align}
        verticalAlign={element.style.verticalAlign}
        lineHeight={element.style.lineHeight}
        letterSpacing={letterSpacing}
        shadowColor="#1f1a17"
        shadowBlur={element.style.shadow ? 4 : 0}
        shadowOpacity={element.style.shadow ? 0.24 : 0}
        shadowOffsetY={element.style.shadow ? 1 : 0}
        wrap="word"
        listening={false}
        visible={chrome?.editingTextId !== element.id}
      />
      {interactive ? (
        <KonvaText
          ref={measureRef}
          text={text}
          width={width}
          fontSize={fontSize}
          fontFamily={fontFamily}
          fontStyle={fontStyle}
          lineHeight={element.style.lineHeight}
          letterSpacing={letterSpacing}
          wrap="word"
          opacity={0}
          listening={false}
        />
      ) : null}
      {interactive ? <Rect width={width} height={height} fill="rgba(0,0,0,0.001)" /> : null}
      {hovered && !selected ? (
        <Rect
          x={-2}
          y={-2}
          width={width + 4}
          height={height + 4}
          stroke="#b26a45"
          strokeWidth={1}
          dash={[4, 3]}
          opacity={0.75}
          listening={false}
        />
      ) : null}
      {overflow && interactive ? (
        <Group
          name="text-overflow-marker"
          x={Math.max(0, width - 11)}
          y={Math.max(0, height - 11)}
          onMouseEnter={() => setOverflowHover(true)}
          onMouseLeave={() => setOverflowHover(false)}
        >
          <Rect width={11} height={11} fill="#b7791f" cornerRadius={2} opacity={0.92} />
          <Line points={[2, 8, 8, 8, 5.5, 3]} closed fill="#fffaf4" listening={false} />
          {overflowHover ? (
            <Group name="text-overflow-tooltip" x={-170} y={-32} listening={false}>
              <Rect width={164} height={24} fill="#2b211c" cornerRadius={4} opacity={0.95} />
              <KonvaText
                text={chrome?.overflowLabel ?? "Text is cut off, enlarge the box"}
                x={7}
                y={6}
                width={150}
                fontSize={10}
                fill="#fffaf4"
                listening={false}
              />
            </Group>
          ) : null}
        </Group>
      ) : null}
    </Group>
  );
}

function ShapeNode({
  element,
  scale,
  handlers,
  fill,
}: {
  element: ShapeElement;
  scale: number;
  handlers: SceneHandlers | undefined;
  fill: string;
}) {
  const width = element.w * scale;
  const height = element.h * scale;
  const interactive = Boolean(handlers?.onPointerDown);
  return (
    <Group
      id={element.id}
      ref={(node) => {
        handlers?.register?.(element.id, node);
      }}
      x={element.x * scale}
      y={element.y * scale}
      rotation={element.rotation}
      opacity={element.opacity}
      draggable={interactive && (handlers?.draggable?.(element) ?? true)}
      onMouseDown={(event) => handlers?.onPointerDown?.(element, event)}
      onTouchStart={(event) => handlers?.onPointerDown?.(element, event)}
      onDragStart={(event) => handlers?.onDragStart?.(element, event)}
      onDragMove={(event) => handlers?.onDragMove?.(element, event)}
      onDragEnd={(event) => handlers?.onDragEnd?.(element, event)}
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
      {interactive ? <Rect width={width} height={height} fill="rgba(0,0,0,0.001)" /> : null}
    </Group>
  );
}

/**
 * One scene for the editor and the preview. Coordinates are always in
 * millimetres; callers change only `scale`, the page rects and the chrome.
 */
export function SpreadScene({
  document,
  spread,
  scale,
  pageRects,
  photos,
  handlers,
  chrome,
  overrides,
  visibleElementIds,
  showPageBorder = false,
  clipRect = null,
}: SceneProps) {
  const elements = visibleElementIds
    ? spread.elements.filter((element) => visibleElementIds.has(element.id))
    : spread.elements;
  const coverWrap = spread.kind === "cover" && pageRects.length === 3;
  return (
    <>
      <Group
        name="print-clip"
        {...(clipRect
          ? {
              clipX: clipRect.x * scale,
              clipY: clipRect.y * scale,
              clipWidth: clipRect.width * scale,
              clipHeight: clipRect.height * scale,
            }
          : {})}
      >
        {coverWrap ? (
          <PageBackground
            background={spread.background}
            page={{
              x: pageRects[0]!.x,
              y: pageRects[0]!.y,
              width: pageRects[2]!.x + pageRects[2]!.width - pageRects[0]!.x,
              height: Math.max(...pageRects.map((page) => page.height)),
            }}
            scale={scale}
            document={document}
          />
        ) : null}
        {pageRects.map((page, index) => (
          <Group key={`page-${index}-${page.x}-${page.y}`}>
            {coverWrap ? (
              spread.coverBackgrounds?.[coverZones[index] ?? "back"] ? (
                <PageBackground
                  background={coverZoneBackground(spread, index)}
                  page={page}
                  scale={scale}
                  document={document}
                />
              ) : null
            ) : (
              <PageBackground
                background={coverZoneBackground(spread, index)}
                page={page}
                scale={scale}
                document={document}
              />
            )}
            {showPageBorder ? (
              <Rect
                x={page.x * scale}
                y={page.y * scale}
                width={page.width * scale}
                height={page.height * scale}
                name="page-border"
                stroke="#d6c7b6"
                strokeWidth={0.8}
                listening={false}
              />
            ) : null}
          </Group>
        ))}
        {elements
          .slice()
          .sort((left, right) => left.z - right.z)
          .map((element) => {
            let rendered: DocumentElement = element;
            if (element.type === "photo-frame") {
              rendered = {
                ...element,
                crop:
                  overrides?.crop?.elementId === element.id ? overrides.crop.crop : element.crop,
                adjustments: overrides?.adjustments?.elementIds.includes(element.id)
                  ? {
                      ...element.adjustments,
                      ...overrides.adjustments.adjustments,
                    }
                  : element.adjustments,
              };
            } else if (element.type === "text" && overrides?.text?.elementId === element.id) {
              const draft = overrides.text;
              rendered = {
                ...element,
                x: draft.x ?? element.x,
                y: draft.y ?? element.y,
                w: draft.w ?? element.w,
                h: draft.h ?? element.h,
                rotation: draft.rotation ?? element.rotation,
                style: {
                  ...element.style,
                  ...(draft.fontSizePt !== undefined ? { fontSizePt: draft.fontSizePt } : {}),
                },
              };
            }
            if (rendered.type === "photo-frame") {
              return (
                <PhotoFrameNode
                  key={rendered.id}
                  element={rendered}
                  scale={scale}
                  photo={rendered.photoId ? photos.get(rendered.photoId) : undefined}
                  handlers={handlers}
                  chrome={chrome}
                />
              );
            }
            if (rendered.type === "text") {
              return (
                <TextNode
                  key={rendered.id}
                  element={rendered}
                  scale={scale}
                  color={resolveAccent(document, rendered.accentSlot, rendered.style.color)}
                  handlers={handlers}
                  chrome={chrome}
                />
              );
            }
            if (rendered.type === "shape") {
              return (
                <ShapeNode
                  key={rendered.id}
                  element={rendered}
                  scale={scale}
                  fill={resolveAccent(document, rendered.accentSlot, rendered.fill)}
                  handlers={handlers}
                />
              );
            }
            if (rendered.type === "sticker") {
              return (
                <StickerNode
                  key={rendered.id}
                  element={rendered}
                  scale={scale}
                  handlers={handlers}
                />
              );
            }
            if (rendered.type === "qr-code") {
              return (
                <QrCodeNode
                  key={rendered.id}
                  element={rendered}
                  scale={scale}
                  handlers={handlers}
                />
              );
            }
            return null;
          })}
      </Group>
      {chrome?.gutterGuide && spread.kind === "interior" && pagesPerSpread(document) === 2
        ? (() => {
            const geometry = interiorGeometry(document);
            if (geometry.pagesPerSpread !== 2 || document.product.binding !== "hardcover") {
              return null;
            }
            const fold = geometry.spreadWidthMm / 2;
            const crosses = elements.some(
              (element) => element.x < fold && element.x + element.w > fold,
            );
            if (!crosses) return null;
            const half = geometry.gutterMm / 2;
            return (
              <Group name="gutter-guide" listening={false}>
                <Rect
                  x={(fold - half) * scale}
                  y={0}
                  width={geometry.gutterMm * scale}
                  height={geometry.spreadHeightMm * scale}
                  fill="#b7791f"
                  opacity={0.1}
                />
                <Line
                  points={[
                    (fold - half) * scale,
                    0,
                    (fold - half) * scale,
                    geometry.spreadHeightMm * scale,
                  ]}
                  stroke="#b7791f"
                  strokeWidth={1}
                  dash={[5, 4]}
                  opacity={0.9}
                />
                <Line
                  points={[
                    (fold + half) * scale,
                    0,
                    (fold + half) * scale,
                    geometry.spreadHeightMm * scale,
                  ]}
                  stroke="#b7791f"
                  strokeWidth={1}
                  dash={[5, 4]}
                  opacity={0.9}
                />
              </Group>
            );
          })()
        : null}
    </>
  );
}

export { pointerShift };

export interface SceneElementBox {
  id: string;
  type: DocumentElement["type"];
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Axis-aligned screen-space boxes for every rendered scene element. */
export function sceneElementBoxes(
  spread: Spread,
  scale: number,
  originXMm = 0,
  originYMm = 0,
): SceneElementBox[] {
  return spread.elements.map((element) => {
    const width = element.w * scale;
    const height = element.h * scale;
    const radians = (element.rotation * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const corners = [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ] as const;
    const xs = corners.map(([x, y]) => x * cos - y * sin);
    const ys = corners.map(([x, y]) => x * sin + y * cos);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return {
      id: element.id,
      type: element.type,
      x: (element.x - originXMm) * scale + left,
      y: (element.y - originYMm) * scale + top,
      w: Math.max(...xs) - left,
      h: Math.max(...ys) - top,
    };
  });
}
