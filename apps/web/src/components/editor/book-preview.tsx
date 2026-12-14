"use client";

import {
  coverGeometry,
  interiorGeometry,
  type PhotoBookDocument,
  type Spread,
} from "@photobook/document";
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Group, Layer, Stage } from "react-konva";

import { useCopy } from "@/components/client-copy";

import { SpreadScene, sceneElementBoxes, type ScenePhoto } from "./book-scene";
import { useMediaQuery } from "./use-media-query";

interface Frame {
  widthMm: number;
  heightMm: number;
  originXMm: number;
  originYMm: number;
  pageRects: Array<{ x: number; y: number; width: number; height: number }>;
  spineXMm: number | null;
  kind: "interior" | "cover";
}

function frameFor(document: PhotoBookDocument, spread: Spread): Frame {
  const interior = interiorGeometry(document);
  if (spread.kind === "cover") {
    const cover = coverGeometry(document);
    const left = cover.backRect.x;
    const top = cover.backRect.y;
    const right = cover.frontRect.x + cover.frontRect.width;
    return {
      widthMm: right - left,
      heightMm: cover.backRect.height,
      originXMm: left,
      originYMm: top,
      pageRects: cover.pageRects.map((rect) => ({ ...rect })),
      spineXMm: cover.spineRect.x + cover.spineRect.width / 2 - left,
      kind: "cover",
    };
  }
  return {
    widthMm: interior.spreadWidthMm,
    heightMm: interior.spreadHeightMm,
    originXMm: 0,
    originYMm: 0,
    pageRects: interior.pageRects.map((rect) => ({ ...rect })),
    spineXMm: interior.spreadWidthMm / 2,
    kind: "interior",
  };
}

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
}: {
  document: PhotoBookDocument;
  spread: Spread;
  photoUrl: (id: string) => string | null;
  showGutter: boolean;
  closedCoverOnly?: boolean;
  coverOnly?: "front" | "back" | undefined;
  className?: string;
  style?: React.CSSProperties;
  quality?: "full" | "low";
}) {
  const baseFrame = useMemo(() => frameFor(document, spread), [document, spread]);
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
        <Stage width={size.width} height={size.height} listening={false}>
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
  const frame = useMemo(() => frameFor(document, spread), [document, spread]);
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

class PreviewErrorBoundary extends Component<
  { children: ReactNode; onRetry: () => void },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Preview failed", error, info.componentStack);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
      >
        <p className="text-sm font-semibold text-cream">The preview could not be rendered.</p>
        <p className="max-w-sm text-xs text-cream/70">
          Your photos and edits are safe. Try loading the preview again.
        </p>
        <button
          type="button"
          onClick={() => {
            this.setState({ failed: false });
            this.props.onRetry();
          }}
          className="rounded-full bg-cream px-4 py-2 text-sm font-semibold text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
        >
          Retry preview
        </button>
      </div>
    );
  }
}

export interface BookPreviewProps {
  document: PhotoBookDocument;
  photos: Record<string, string | null>;
  title: string;
  onClose: () => void;
  actions?: ReactNode;
  startClosed?: boolean;
  footer?: ReactNode;
  /** Storefront flip-through: front cover, interiors, back cover; no spine page. */
  storefront?: boolean;
}

interface PreviewEntry {
  spread: Spread;
  coverOnly?: "front" | "back" | undefined;
}

export function BookPreview({
  document,
  photos,
  title,
  onClose,
  actions,
  startClosed = false,
  footer,
  storefront = false,
}: BookPreviewProps) {
  const t = useCopy("editor");
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [closed, setClosed] = useState(startClosed);
  const [index, setIndex] = useState(0);
  const [pageTurn, setPageTurn] = useState(!reducedMotion);
  const [direction, setDirection] = useState<"forward" | "backward">("forward");
  const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const entries = useMemo<PreviewEntry[]>(
    () =>
      storefront
        ? [
            { spread: document.cover, coverOnly: "front" },
            ...document.spreads.map((spread) => ({ spread })),
            { spread: document.cover, coverOnly: "back" },
          ]
        : [{ spread: document.cover }, ...document.spreads.map((spread) => ({ spread }))],
    [document, storefront],
  );
  const current = entries[index] ?? entries[0]!;
  const layflat = document.product.binding === "layflat";
  const photoUrl = useCallback((id: string) => photos[id] ?? null, [photos]);

  const go = useCallback(
    (next: number, dir: "forward" | "backward") => {
      const clamped = Math.max(0, Math.min(entries.length - 1, next));
      if (clamped === index) return;
      setDirection(dir);
      setIndex(clamped);
    },
    [entries.length, index],
  );

  useEffect(() => {
    // Portals need a client document; this only runs once after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted) closeRef.current?.focus();
  }, [mounted]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        if (closed) setClosed(false);
        else go(index + 1, "forward");
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        if (!closed) go(index - 1, "backward");
      } else if (event.key === "Home") {
        event.preventDefault();
        setClosed(false);
        setIndex(0);
      } else if (event.key === "End") {
        event.preventDefault();
        setClosed(false);
        setIndex(entries.length - 1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closed, entries.length, go, index, onClose]);

  const label =
    current.coverOnly === "back"
      ? t("backCover")
      : current.coverOnly === "front" || current.spread.kind === "cover"
        ? t("previewFrontCover")
        : t("previewSpread", { number: index });

  if (!mounted) return null;

  return createPortal(
    <PreviewErrorBoundary key={retryKey} onRetry={() => setRetryKey((key) => key + 1)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("previewOf", { title })}
        className="fixed inset-0 z-[130] flex flex-col bg-ink-950 text-cream"
        onTouchStart={(event) => {
          const touch = event.touches[0];
          if (touch) setTouchStart({ x: touch.clientX, y: touch.clientY });
        }}
        onTouchEnd={(event) => {
          if (!touchStart) return;
          const touch = event.changedTouches[0];
          if (!touch) return;
          const dx = touch.clientX - touchStart.x;
          const dy = touch.clientY - touchStart.y;
          setTouchStart(null);
          if (Math.abs(dx) < 40 || Math.abs(dy) > Math.abs(dx)) return;
          if (dx < 0) {
            if (closed) setClosed(false);
            else go(index + 1, "forward");
          } else {
            go(index - 1, "backward");
          }
        }}
      >
        <header className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2 sm:px-5">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-full border border-white/20 px-3 py-1.5 text-xs font-semibold text-cream hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream"
            aria-label={t("closePreview")}
          >
            {t("closePreview")}
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{title}</p>
            <p className="text-[11px] text-cream/60">
              {layflat ? t("previewLayflat") : t("previewStandard")} · {t("readOnly")}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <label className="flex items-center gap-1.5 text-[11px] text-cream/70">
              <input
                type="checkbox"
                checked={pageTurn}
                disabled={reducedMotion}
                onChange={(event) => setPageTurn(event.target.checked)}
                className="h-3.5 w-3.5 accent-cream"
              />
              {t("pageTurn")}
            </label>
            {actions}
          </div>
        </header>

        <main className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3 sm:p-6">
          {closed ? (
            <div className="flex max-h-full flex-col items-center gap-4">
              <div className="h-[58vh] w-[76vw] max-w-[720px]">
                <FitSpread
                  document={document}
                  spread={document.cover}
                  photoUrl={photoUrl}
                  showGutter={false}
                  closedCoverOnly
                  label={t("previewFrontCover")}
                />
              </div>
              <button
                type="button"
                onClick={() => setClosed(false)}
                className="rounded-full bg-cream px-5 py-2 text-sm font-semibold text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
              >
                {t("openBook")}
              </button>
            </div>
          ) : (
            <div
              key={`${index}-${pageTurn ? direction : "static"}`}
              className={`flex h-full w-full items-center justify-center ${
                pageTurn && !reducedMotion
                  ? direction === "forward"
                    ? "animate-[preview-in-forward_260ms_ease-out]"
                    : "animate-[preview-in-backward_260ms_ease-out]"
                  : ""
              }`}
            >
              <div className="h-full w-full">
                <FitSpread
                  document={document}
                  spread={current.spread}
                  photoUrl={photoUrl}
                  showGutter={!layflat && current.spread.kind === "interior"}
                  coverOnly={current.coverOnly}
                  label={label}
                />
              </div>
            </div>
          )}

          {!closed ? (
            <>
              <button
                type="button"
                onClick={() => go(index - 1, "backward")}
                disabled={index === 0}
                className="absolute left-2 top-1/2 z-10 -translate-y-1/2 rounded-full bg-white/10 p-3 text-2xl leading-none text-cream backdrop-blur hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream disabled:opacity-20 sm:left-4"
                aria-label={t("previousSpread")}
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => go(index + 1, "forward")}
                disabled={index === entries.length - 1}
                className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded-full bg-white/10 p-3 text-2xl leading-none text-cream backdrop-blur hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream disabled:opacity-20 sm:right-4"
                aria-label={t("nextSpread")}
              >
                ›
              </button>
            </>
          ) : null}
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-3 py-2 text-[11px] text-cream/70 sm:px-5">
          <span>
            {closed ? t("closedBook") : label} ·{" "}
            {t("pageOf", { current: index + 1, total: entries.length })}
          </span>
          <span className="flex items-center gap-2">
            {footer}
            <span aria-hidden>{t("previewKeyboardHint")}</span>
          </span>
        </footer>
      </div>
    </PreviewErrorBoundary>,
    globalThis.document.body,
  );
}
