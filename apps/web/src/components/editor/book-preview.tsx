"use client";

import {
  coverGeometry,
  interiorGeometry,
  pointsToMm,
  resolveAccent,
  resolveBackgroundColour,
  type DocumentElement,
  type PhotoBookDocument,
  type PhotoFrameElement,
  type Spread,
} from "@photobook/document";
import { patternDataUrl, stickerDataUrl } from "@photobook/layout";
import QRCode from "qrcode";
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

import { useCopy } from "@/components/client-copy";

import { fontCssStack } from "./editor-fonts";
import { useAdjustedImage } from "./use-adjusted-image";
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
      pageRects: [
        {
          x: cover.backRect.x - left,
          y: 0,
          width: cover.backRect.width,
          height: cover.backRect.height,
        },
        {
          x: cover.spineRect.x - left,
          y: 0,
          width: cover.spineRect.width,
          height: cover.spineRect.height,
        },
        {
          x: cover.frontRect.x - left,
          y: 0,
          width: cover.frontRect.width,
          height: cover.frontRect.height,
        },
      ],
      spineXMm: cover.backRect.width,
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

function useQr(value: string, foreground: string, background: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: 384,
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

function PreviewCanvas({
  canvas,
  className,
  style,
}: {
  canvas: HTMLCanvasElement | null;
  className?: string;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    target.width = canvas?.width ?? 1;
    target.height = canvas?.height ?? 1;
    const context = target.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, target.width, target.height);
    if (canvas) context.drawImage(canvas, 0, 0);
    target.style.visibility = canvas ? "visible" : "hidden";
  }, [canvas]);
  return <canvas ref={ref} className={className} style={style} aria-hidden />;
}

function PreviewPhoto({
  element,
  url,
  frame,
  maxEdge,
  quality,
}: {
  element: PhotoFrameElement;
  url: string | null;
  frame: Frame;
  maxEdge: number;
  quality: "full" | "low";
}) {
  const widthPercent = (element.w / frame.widthMm) * 100;
  const heightPercent = (element.h / frame.heightMm) * 100;
  const { canvas } = useAdjustedImage(url, element.adjustments, {
    maxEdge,
    quality,
  });
  if (!canvas) {
    return (
      <div
        className="bg-sand-200 absolute overflow-hidden rounded-[2px]"
        style={{
          left: `${((element.x - frame.originXMm) / frame.widthMm) * 100}%`,
          top: `${((element.y - frame.originYMm) / frame.heightMm) * 100}%`,
          width: `${widthPercent}%`,
          height: `${heightPercent}%`,
          transform: `rotate(${element.rotation}deg)`,
          opacity: element.opacity,
          zIndex: element.z + 1,
        }}
      />
    );
  }
  const imageAspect = canvas.width / Math.max(1, canvas.height);
  const frameAspect = element.w / Math.max(1, element.h);
  const coverWidth = imageAspect > frameAspect ? (imageAspect / frameAspect) * 100 : 100;
  const coverHeight = imageAspect > frameAspect ? 100 : (frameAspect / imageAspect) * 100;
  const zoom = Math.max(1, element.crop.zoom);
  const renderedWidth = coverWidth * zoom;
  const renderedHeight = coverHeight * zoom;
  const left = -(renderedWidth - 100) * element.crop.x;
  const top = -(renderedHeight - 100) * element.crop.y;
  return (
    <div
      className="absolute overflow-hidden"
      style={{
        left: `${((element.x - frame.originXMm) / frame.widthMm) * 100}%`,
        top: `${((element.y - frame.originYMm) / frame.heightMm) * 100}%`,
        width: `${widthPercent}%`,
        height: `${heightPercent}%`,
        transform: `rotate(${element.rotation}deg)`,
        opacity: element.opacity,
        zIndex: element.z + 1,
        borderRadius: element.border.widthMm > 0 ? `${element.border.widthMm}mm` : 0,
        border:
          element.border.widthMm > 0
            ? `${element.border.widthMm}mm solid ${element.border.color}`
            : undefined,
        boxShadow: element.shadow ? "0 6px 18px rgba(31,26,23,0.25)" : undefined,
      }}
    >
      <PreviewCanvas
        canvas={canvas}
        style={{
          position: "absolute",
          left: `${left}%`,
          top: `${top}%`,
          width: `${renderedWidth}%`,
          height: `${renderedHeight}%`,
          transform: `rotate(${element.crop.straighten ?? 0}deg) scaleX(${element.crop.flipX ? -1 : 1}) scaleY(${element.crop.flipY ? -1 : 1})`,
        }}
      />
    </div>
  );
}

function PreviewElement({
  element,
  document,
  frame,
  photoUrl,
  maxEdge,
  quality,
}: {
  element: DocumentElement;
  document: PhotoBookDocument;
  frame: Frame;
  photoUrl: (id: string) => string | null;
  maxEdge: number;
  quality: "full" | "low";
}) {
  const shared: React.CSSProperties = {
    left: `${((element.x - frame.originXMm) / frame.widthMm) * 100}%`,
    top: `${((element.y - frame.originYMm) / frame.heightMm) * 100}%`,
    width: `${(element.w / frame.widthMm) * 100}%`,
    height: `${(element.h / frame.heightMm) * 100}%`,
    transform: `rotate(${element.rotation}deg)`,
    opacity: element.opacity,
    zIndex: element.z + 1,
  };
  if (element.type === "photo-frame") {
    return (
      <PreviewPhoto
        element={element}
        url={element.photoId ? photoUrl(element.photoId) : null}
        frame={frame}
        maxEdge={maxEdge}
        quality={quality}
      />
    );
  }
  if (element.type === "text") {
    const color = resolveAccent(document, element.accentSlot, element.style.color);
    return (
      <div
        className="absolute overflow-hidden whitespace-pre-wrap"
        style={{
          ...shared,
          color,
          fontFamily: fontCssStack(element.style.fontFamily, element.style.fontFallbackFamily),
          fontWeight: element.style.weight,
          fontStyle: element.style.italic ? "italic" : "normal",
          textAlign: element.style.align,
          lineHeight: element.style.lineHeight,
          letterSpacing: `${(pointsToMm(element.style.letterSpacingPt) / frame.heightMm) * 100}cqh`,
          fontSize: `${(pointsToMm(element.style.fontSizePt) / frame.heightMm) * 100}cqh`,
          display: "flex",
          flexDirection: "column",
          justifyContent:
            element.style.verticalAlign === "middle"
              ? "center"
              : element.style.verticalAlign === "bottom"
                ? "flex-end"
                : "flex-start",
          textShadow: element.style.shadow ? "0 1px 3px rgba(31,26,23,0.3)" : undefined,
          wordBreak: "break-word",
        }}
      >
        {element.content}
      </div>
    );
  }
  if (element.type === "shape") {
    const fill = resolveAccent(document, element.accentSlot, element.fill);
    return (
      <div
        className="absolute"
        style={{
          ...shared,
          backgroundColor: fill,
          border:
            element.strokeWidthMm > 0
              ? `${(element.strokeWidthMm / frame.heightMm) * 100}cqh solid ${element.stroke}`
              : undefined,
          borderRadius:
            element.shape === "ellipse"
              ? "9999px"
              : `${(element.radiusMm / frame.heightMm) * 100}cqh`,
        }}
      />
    );
  }
  if (element.type === "sticker") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={stickerDataUrl(element.assetId, element.tint)}
        alt=""
        className="absolute object-contain"
        style={shared}
        draggable={false}
      />
    );
  }
  if (element.type === "qr-code") {
    return <PreviewQr element={element} style={shared} />;
  }
  return null;
}

function PreviewQr({
  element,
  style,
}: {
  element: { url: string; foreground: string; background: string };
  style: React.CSSProperties;
}) {
  const url = useQr(element.url, element.foreground, element.background);
  if (!url) return null;
  // The QR image is generated locally as a data URL; next/image cannot optimise it.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" className="absolute" style={style} draggable={false} />;
}

export function SpreadView({
  document,
  spread,
  photoUrl,
  showGutter,
  closedCoverOnly,
  className,
  style,
  maxEdge = 1400,
  quality = "full",
}: {
  document: PhotoBookDocument;
  spread: Spread;
  photoUrl: (id: string) => string | null;
  showGutter: boolean;
  closedCoverOnly?: boolean;
  className?: string;
  style?: React.CSSProperties;
  maxEdge?: number;
  quality?: "full" | "low";
}) {
  const baseFrame = useMemo(() => frameFor(document, spread), [document, spread]);
  const frame = useMemo(() => {
    if (!closedCoverOnly) return baseFrame;
    const front = baseFrame.pageRects[2];
    if (!front) return baseFrame;
    return {
      ...baseFrame,
      originXMm: baseFrame.originXMm + front.x,
      widthMm: front.width,
      pageRects: baseFrame.pageRects.map((rect) => ({ ...rect, x: rect.x - front.x })),
    };
  }, [baseFrame, closedCoverOnly]);
  const background = spread.background;
  const resolved = resolveBackgroundColour(document, background);
  const baseColour =
    background.type === "color" || background.type === "pattern"
      ? (resolved ?? background.color)
      : "#fffaf4";
  const backgroundStyle: React.CSSProperties =
    background.type === "pattern"
      ? {
          backgroundColor: "#fffaf4",
          backgroundImage: `url("${patternDataUrl(background.patternId, baseColour)}")`,
          backgroundSize: `${background.scale * 80}px`,
        }
      : { backgroundColor: background.type === "color" ? baseColour : "#fffaf4" };

  const visible = closedCoverOnly
    ? spread.elements.filter((element) => {
        const center = element.x + element.w / 2;
        const front = baseFrame.pageRects[2];
        if (!front) return true;
        const left = baseFrame.originXMm + front.x;
        return center >= left && center <= left + front.width;
      })
    : spread.elements;

  return (
    <div
      className={`relative overflow-hidden rounded-[2px] bg-cream shadow-lift ${className ?? ""}`}
      style={{
        aspectRatio: `${frame.widthMm} / ${frame.heightMm}`,
        containerType: "size",
        ...backgroundStyle,
        ...style,
      }}
    >
      {frame.pageRects.map((page, index) => (
        <div
          key={`page-${index}`}
          className="absolute border border-ink-950/5"
          style={{
            left: `${(page.x / frame.widthMm) * 100}%`,
            top: `${(page.y / frame.heightMm) * 100}%`,
            width: `${(page.width / frame.widthMm) * 100}%`,
            height: `${(page.height / frame.heightMm) * 100}%`,
            backgroundColor: background.type === "color" ? `${baseColour}` : undefined,
            opacity: background.type === "color" ? background.opacity : 1,
            zIndex: 0,
          }}
        />
      ))}
      {visible
        .slice()
        .sort((left, right) => left.z - right.z)
        .map((element) => (
          <PreviewElement
            key={element.id}
            element={element}
            document={document}
            frame={frame}
            photoUrl={photoUrl}
            maxEdge={maxEdge}
            quality={quality}
          />
        ))}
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
  label,
  maxEdge = 1400,
  quality = "full",
}: {
  document: PhotoBookDocument;
  spread: Spread;
  photoUrl: (id: string) => string | null;
  showGutter: boolean;
  closedCoverOnly?: boolean;
  label: string;
  maxEdge?: number;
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
          maxEdge={maxEdge}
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
}

export function BookPreview({
  document,
  photos,
  title,
  onClose,
  actions,
  startClosed = false,
  footer,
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
  const entries = useMemo(() => [document.cover, ...document.spreads], [document]);
  const current = entries[index] ?? document.cover;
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
    current.kind === "cover" ? t("previewFrontCover") : t("previewSpread", { number: index });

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
                  spread={current}
                  photoUrl={photoUrl}
                  showGutter={!layflat && current.kind === "interior"}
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
