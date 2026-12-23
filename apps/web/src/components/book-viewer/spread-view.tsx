"use client";

import type { PhotoBookDocument, Spread } from "@photobook/document";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Group, Layer, Stage } from "react-konva";

import { SpreadScene, sceneElementBoxes, type ScenePhoto } from "../editor/book-scene";

import { stagePixelRatio } from "./config";
import { faceFrameFor, spreadFrameFor, type PageFaceName } from "./geometry";

export function SpreadView({
  document,
  spread,
  photoUrl,
  showGutter,
  closedCoverOnly,
  coverOnly,
  className,
  style,
  quality = "full",
  pixelRatio,
}: {
  document: PhotoBookDocument;
  spread: Spread;
  photoUrl: (id: string) => string | null;
  showGutter: boolean;
  closedCoverOnly?: boolean;
  coverOnly?: "front" | "back" | undefined;
  className?: string;
  style?: CSSProperties;
  quality?: "full" | "low";
  pixelRatio?: number;
}) {
  const baseFrame = useMemo(() => spreadFrameFor(document, spread), [document, spread]);
  const selectedCoverSide = coverOnly ?? (closedCoverOnly ? "front" : null);
  const frame = useMemo(() => {
    if (!selectedCoverSide) return baseFrame;
    const page = baseFrame.pageRects[selectedCoverSide === "back" ? 0 : 2];
    if (!page) return baseFrame;
    return {
      ...baseFrame,
      originXMm: page.x,
      widthMm: page.width,
      heightMm: page.height,
      spineXMm: null,
    };
  }, [baseFrame, selectedCoverSide]);
  const visibleElementIds = useMemo(() => {
    if (!selectedCoverSide) return null;
    const page = baseFrame.pageRects[selectedCoverSide === "back" ? 0 : 2];
    if (!page) return null;
    return new Set(
      spread.elements
        .filter((element) => {
          const center = element.x + element.w / 2;
          return center >= page.x && center <= page.x + page.width;
        })
        .map((element) => element.id),
    );
  }, [baseFrame.pageRects, selectedCoverSide, spread.elements]);
  const photos = useMemo(() => {
    const ids = new Set<string>();
    for (const element of spread.elements) {
      if (element.type === "photo-frame" && element.photoId) ids.add(element.photoId);
    }
    return new Map<string, ScenePhoto>([...ids].map((id) => [id, { previewUrl: photoUrl(id) }]));
  }, [photoUrl, spread.elements]);
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const update = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      setSize((current) =>
        Math.abs(current.width - rect.width) < 1 && Math.abs(current.height - rect.height) < 1
          ? current
          : { width: rect.width, height: rect.height },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const scale = size.width > 0 ? size.width / frame.widthMm : 0;
  const clipRect = useMemo(
    () => ({
      x: frame.originXMm,
      y: frame.originYMm,
      width: frame.widthMm,
      height: frame.heightMm,
    }),
    [frame.heightMm, frame.originXMm, frame.originYMm, frame.widthMm],
  );
  const boxes = useMemo(
    () =>
      scale > 0
        ? sceneElementBoxes(spread, scale, frame.originXMm, frame.originYMm).filter(
            (box) => !visibleElementIds || visibleElementIds.has(box.id),
          )
        : [],
    [frame.originXMm, frame.originYMm, scale, spread, visibleElementIds],
  );

  return (
    <div
      ref={hostRef}
      data-preview-frame={`${frame.widthMm}x${frame.heightMm}`}
      data-scene-boxes={JSON.stringify(boxes)}
      className={`relative overflow-hidden rounded-[2px] bg-cream shadow-lift ${className ?? ""}`}
      style={{
        aspectRatio: `${frame.widthMm} / ${frame.heightMm}`,
        ...style,
      }}
    >
      {size.width > 0 ? (
        <Stage
          width={size.width}
          height={size.height}
          pixelRatio={pixelRatio ?? stagePixelRatio()}
          listening={false}
        >
          <Layer>
            <Group x={-frame.originXMm * scale} y={-frame.originYMm * scale}>
              <SpreadScene
                document={document}
                spread={spread}
                scale={scale}
                pageRects={baseFrame.pageRects}
                photos={photos}
                visibleElementIds={visibleElementIds}
                clipRect={clipRect}
                chrome={{
                  dpiBadges: false,
                  cropModeId: null,
                  editingTextId: null,
                  lowQuality: quality === "low",
                }}
              />
            </Group>
          </Layer>
        </Stage>
      ) : null}
      {showGutter && frame.spineXMm !== null ? (
        <div
          className="pointer-events-none absolute inset-y-0 w-8 -translate-x-1/2 bg-gradient-to-r from-transparent via-ink-950/10 to-transparent"
          style={{ left: `${(frame.spineXMm / frame.widthMm) * 100}%`, zIndex: 50 }}
          aria-hidden
        />
      ) : null}
    </div>
  );
}

export function FitSpread({
  document,
  spread,
  photoUrl,
  showGutter,
  closedCoverOnly,
  coverOnly,
  label,
  quality = "full",
}: {
  document: PhotoBookDocument;
  spread: Spread;
  photoUrl: (id: string) => string | null;
  showGutter: boolean;
  closedCoverOnly?: boolean;
  coverOnly?: "front" | "back" | undefined;
  label: string;
  quality?: "full" | "low";
}) {
  const frame = useMemo(() => spreadFrameFor(document, spread), [document, spread]);
  const aspect = frame.widthMm / Math.max(1, frame.heightMm);
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    function update() {
      const rect = host?.getBoundingClientRect();
      if (!rect || rect.width < 1 || rect.height < 1) return;
      const width = Math.min(rect.width, rect.height * aspect);
      const height = width / aspect;
      setSize((current) =>
        Math.abs(current.width - width) < 1 && Math.abs(current.height - height) < 1
          ? current
          : { width: Math.floor(width), height: Math.floor(height) },
      );
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [aspect]);

  return (
    <div ref={hostRef} className="flex h-full w-full items-center justify-center">
      {size.width > 0 ? (
        <SpreadView
          document={document}
          spread={spread}
          photoUrl={photoUrl}
          showGutter={showGutter}
          closedCoverOnly={closedCoverOnly ?? false}
          coverOnly={coverOnly}
          quality={quality}
          style={{ width: size.width, height: size.height }}
        />
      ) : (
        <div
          role="status"
          aria-label={label}
          className="flex h-full w-full items-center justify-center"
        >
          <span className="h-8 w-8 animate-spin rounded-full border-2 border-cream/25 border-t-cream" />
        </div>
      )}
    </div>
  );
}

export interface PageFaceProps {
  document: PhotoBookDocument;
  spread: Spread;
  face: PageFaceName;
  photoUrl: (id: string) => string | null;
  width: number;
  height: number;
  quality?: "full" | "low";
  pixelRatio?: number;
  className?: string;
  style?: CSSProperties;
  /** Extra attribute for tests to verify the rendered state/face. */
  "data-face-role"?: string;
}

/**
 * One trimmed page (or front/back cover face) rendered by the shared
 * `SpreadScene`. The stage is sized to the trim rect and clipped to it, so
 * bleed/turn-in never appears in the preview; the base cover wrap rects are
 * still passed so zone backgrounds and wrap elements split correctly.
 */
export function PageFace({
  document,
  spread,
  face,
  photoUrl,
  width,
  height,
  quality = "full",
  pixelRatio,
  className,
  style,
  "data-face-role": faceRole,
}: PageFaceProps) {
  const frame = useMemo(() => faceFrameFor(document, spread, face), [document, spread, face]);
  const photos = useMemo(() => {
    const ids = new Set<string>();
    for (const element of spread.elements) {
      if (element.type === "photo-frame" && element.photoId) ids.add(element.photoId);
    }
    return new Map<string, ScenePhoto>([...ids].map((id) => [id, { previewUrl: photoUrl(id) }]));
  }, [photoUrl, spread.elements]);
  const scale = width > 0 ? width / frame.widthMm : 0;
  const boxes = useMemo(
    () => (scale > 0 ? sceneElementBoxes(spread, scale, frame.originXMm, frame.originYMm) : []),
    [frame.originXMm, frame.originYMm, scale, spread],
  );

  return (
    <div
      data-page-face={face}
      data-face-role={faceRole}
      data-preview-frame={`${frame.widthMm}x${frame.heightMm}`}
      data-scene-boxes={JSON.stringify(boxes)}
      className={`relative overflow-hidden bg-cream ${className ?? ""}`}
      style={{
        width,
        height,
        aspectRatio: `${frame.widthMm} / ${frame.heightMm}`,
        ...style,
      }}
    >
      {width > 0 && height > 0 ? (
        <Stage
          width={width}
          height={height}
          pixelRatio={pixelRatio ?? stagePixelRatio()}
          listening={false}
        >
          <Layer>
            <Group x={-frame.originXMm * scale} y={-frame.originYMm * scale}>
              <SpreadScene
                document={document}
                spread={spread}
                scale={scale}
                pageRects={frame.pageRects}
                photos={photos}
                clipRect={frame.clipRect}
                chrome={{
                  dpiBadges: false,
                  cropModeId: null,
                  editingTextId: null,
                  lowQuality: quality === "low",
                }}
              />
            </Group>
          </Layer>
        </Stage>
      ) : null}
    </div>
  );
}
