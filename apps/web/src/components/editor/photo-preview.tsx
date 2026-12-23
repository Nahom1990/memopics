"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  memo,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type DragEvent,
  type FocusEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { useCopy } from "@/components/client-copy";

import { clearPreviewImage, loadPreviewImage, peekPreviewImage } from "./photo-preview-cache";
import type { PhotoPreviewItem } from "./photo-preview-data";
import { createHoverIntent, type HoverIntent } from "./photo-preview-hover";
import {
  computePhotoPreviewPlacement,
  sanitizePhotoName,
  type PreviewPlacement,
  type PreviewRect,
} from "./photo-preview-layout";
import { useMediaQuery } from "./use-media-query";
import { computePhotoQuality, dpiEntryForSize } from "./photo-quality";

const CARD_ID = "photo-hover-preview-card";
const OVERLAY_ID = "photo-hover-preview-overlay";
// Rapid thumbnail switches should not queue a preview request per item; only
// start loading once the active photo settles for a few frames.
const PREVIEW_LOAD_DEBOUNCE_MS = 60;
const LONG_PRESS_MS = 400;
const TOUCH_MOVE_TOLERANCE_PX = 8;
const HOVER_PREFETCH_MS = 120;

type PreviewMode = "hover" | "focus" | "pinned";

interface ActivePreview {
  item: PhotoPreviewItem;
  anchorRect: PreviewRect;
  mode: PreviewMode;
}

interface RefreshPreview {
  previewUrl?: string | null;
  thumbUrl?: string | null;
}

interface PhotoPreviewContextValue {
  hoverEnter(item: PhotoPreviewItem, anchor: HTMLElement): void;
  hoverLeave(): void;
  focusEnter(item: PhotoPreviewItem, anchor: HTMLElement): void;
  focusLeave(): void;
  showPinned(item: PhotoPreviewItem, anchor: HTMLElement): void;
  hide(): void;
  cancelHide(): void;
  subscribe(listener: () => void): () => void;
  describedBy(itemId: string): string | undefined;
}

const PhotoPreviewContext = createContext<PhotoPreviewContextValue | null>(null);

const PreviewChildren = memo(function PreviewChildren({ children }: { children: ReactNode }) {
  return <>{children}</>;
});
PreviewChildren.displayName = "PreviewChildren";

export interface PhotoPreviewProviderProps {
  children: ReactNode;
  panelRef: RefObject<HTMLElement | null>;
  currentSizeKey: string;
  currentSizeLabel: string;
  dpiGood?: number;
  dpiCaution?: number;
  refreshItem?: (id: string) => Promise<RefreshPreview | null>;
  phoneOverlay?: boolean;
}

function rectOf(element: HTMLElement): PreviewRect {
  const rect = element.getBoundingClientRect();
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

function hasExternalDialog(panel: HTMLElement | null): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).some(
    (dialog) =>
      dialog.id !== OVERLAY_ID &&
      !dialog.closest(`#${OVERLAY_ID}`) &&
      !panel?.contains(dialog) &&
      // On phones the Images panel lives inside its own sheet dialog; that
      // enclosing sheet is not an external dialog and must not suppress previews.
      !dialog.contains(panel),
  );
}

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

function reasonKey(reason: string | null): string | null {
  switch (reason) {
    case "low-resolution":
      return "qualityReasonLowResolution";
    case "resolution-caution":
      return "qualityReasonResolutionCaution";
    case "blurry":
      return "qualityReasonBlurry";
    case "near-duplicate":
      return "qualityReasonNearDuplicate";
    case "exposure":
      return "qualityReasonExposure";
    case "too-small":
      return "qualityReasonTooSmall";
    default:
      return null;
  }
}

function qualityLabelKey(level: string): string {
  switch (level) {
    case "outstanding":
      return "qualityOutstanding";
    case "fair":
      return "qualityFair";
    case "low":
      return "qualityLow";
    default:
      return "qualityGood";
  }
}

function QualityIcon({ level }: { level: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {level === "outstanding" ? (
        <path d="m8 1.8 1.9 3.8 4.2.6-3 3 .7 4.2L8 11.4l-3.8 2 .7-4.2-3-3 4.2-.6z" />
      ) : level === "good" ? (
        <>
          <circle cx="8" cy="8" r="6" />
          <path d="m5.3 8.2 1.8 1.8 3.6-4" />
        </>
      ) : level === "fair" ? (
        <>
          <circle cx="8" cy="8" r="6" />
          <path d="M5 8h6" />
        </>
      ) : (
        <>
          <path d="M8 2.2 14 13H2z" />
          <path d="M8 6.2v3.2M8 11.4h.01" />
        </>
      )}
    </svg>
  );
}

function QualityBadge({
  level,
  label,
  reason,
  title,
}: {
  level: string;
  label: string;
  reason: string | null;
  title: string;
}) {
  const tone =
    level === "outstanding"
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : level === "good"
        ? "border-line bg-surface-muted text-ink-800"
        : level === "fair"
          ? "border-amber-200 bg-amber-50 text-amber-950"
          : "border-red-200 bg-red-50 text-red-950";
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${tone}`}
      title={title}
      aria-label={reason ? `${label}: ${reason}` : label}
    >
      <QualityIcon level={level} />
      <span>{label}</span>
    </span>
  );
}

function PhotoPreviewCardContent({
  item,
  quality,
  imageUrl,
  loading,
  loaded,
  error,
  onRetry,
  reason,
  className,
}: {
  item: PhotoPreviewItem;
  quality: ReturnType<typeof computePhotoQuality>;
  imageUrl: string | null;
  loading: boolean;
  loaded: boolean;
  error: boolean;
  onRetry: () => void;
  reason: string | null;
  className?: string;
}) {
  const t = useCopy("editor");
  const displayName = sanitizePhotoName(item.name) || t("photoPreview");
  const label = t(qualityLabelKey(quality.level));
  const dimensions =
    item.width && item.height
      ? t("qualityDimensions", { width: item.width, height: item.height })
      : null;
  const taken = formatDate(item.capturedAt);
  const takenLabel = taken ? t("qualityTaken", { date: taken }) : null;
  const usedLabel =
    item.usedCount && item.usedCount > 0 ? t("timesUsed", { count: item.usedCount }) : null;
  const meta = [dimensions, takenLabel, usedLabel].filter(Boolean).join(" · ");

  return (
    <div
      className={`flex max-h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface-raised text-ink-950 shadow-lift ${className ?? ""}`}
    >
      <div className="relative min-h-0 flex-1 overflow-hidden bg-surface-muted">
        {item.thumbUrl ? (
          // Blur-up placeholder from the already-loaded thumbnail. This is only
          // a placeholder; the visible derivative below is always previewUrl.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.thumbUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full scale-105 object-cover opacity-70 blur-sm"
            draggable={false}
          />
        ) : null}
        {imageUrl && !error ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`preview-${imageUrl}`}
            src={imageUrl}
            alt={t("photoPreviewFor", { name: displayName })}
            className={`relative h-full w-full object-contain motion-safe:transition-opacity motion-safe:duration-300 ${
              loaded ? "opacity-100" : "opacity-0"
            }`}
            draggable={false}
          />
        ) : null}
        {loading && !loaded ? (
          <span
            role="status"
            className="absolute inset-0 flex items-center justify-center bg-surface-muted/75 text-xs text-ink-600 motion-safe:animate-pulse"
          >
            {t("photoPreviewLoading")}
          </span>
        ) : null}
        {error ? (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface-muted px-4 text-center text-xs text-ink-700">
            <span>{t("photoPreviewError")}</span>
            <button
              type="button"
              onClick={onRetry}
              className="min-h-9 rounded-md border border-line bg-surface-raised px-3 text-xs font-semibold text-ink-900 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {t("photoPreviewRetry")}
            </button>
          </span>
        ) : null}
      </div>
      <div className="shrink-0 space-y-1 border-t border-line px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <p
            className="min-w-0 flex-1 truncate text-xs font-semibold text-ink-950"
            title={displayName}
          >
            {displayName}
          </p>
          <QualityBadge
            level={quality.level}
            label={label}
            reason={reason}
            title={reason ?? label}
          />
        </div>
        {meta ? <p className="truncate text-[10px] text-ink-500">{meta}</p> : null}
      </div>
    </div>
  );
}

export function PhotoPreviewProvider({
  children,
  panelRef,
  currentSizeKey,
  currentSizeLabel,
  dpiGood = 200,
  dpiCaution = 150,
  refreshItem,
  phoneOverlay: phoneOverlayProp,
}: PhotoPreviewProviderProps) {
  const phoneViewport = useMediaQuery("(max-width: 767px)");
  const phoneOverlay = phoneOverlayProp ?? phoneViewport;
  const [active, setActive] = useState<ActivePreview | null>(null);
  const activeRef = useRef<ActivePreview | null>(null);
  const listenersRef = useRef(new Set<() => void>());
  const dialogOpenRef = useRef(false);
  const showRef = useRef<(item: PhotoPreviewItem, anchor: HTMLElement, mode: PreviewMode) => void>(
    () => {},
  );
  const hideRef = useRef<() => void>(() => {});
  const pendingRef = useRef<{ item: PhotoPreviewItem; anchor: HTMLElement } | null>(null);
  const refreshedRef = useRef(false);
  const intentRef = useRef<HoverIntent | null>(null);
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [placement, setPlacement] = useState<PreviewPlacement | null>(null);
  const [keepInteractive, setKeepInteractive] = useState(false);

  const subscribe = useCallback((listener: () => void) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    activeRef.current = active;
    for (const listener of listenersRef.current) listener();
  }, [active]);

  const clearPrefetch = useCallback(() => {
    if (!prefetchTimerRef.current) return;
    clearTimeout(prefetchTimerRef.current);
    prefetchTimerRef.current = null;
  }, []);

  const hideNow = useCallback(() => {
    clearPrefetch();
    pendingRef.current = null;
    setActive(null);
    setPlacement(null);
    setKeepInteractive(false);
    setImageUrl(null);
    setLoading(false);
    setLoaded(false);
    setError(false);
  }, [clearPrefetch, setActive, setError, setImageUrl, setLoaded, setLoading, setPlacement]);

  useEffect(() => {
    hideRef.current = hideNow;
  }, [hideNow]);

  const showNow = useCallback(
    (item: PhotoPreviewItem, anchor: HTMLElement, mode: PreviewMode) => {
      clearPrefetch();
      const panel = panelRef.current;
      if (!panel || dialogOpenRef.current) {
        hideNow();
        return;
      }
      const anchorRect = rectOf(anchor);
      const panelRect = rectOf(panel);
      const next: ActivePreview = { item, anchorRect, mode };
      if (mode !== "pinned") {
        const nextPlacement = computePhotoPreviewPlacement({
          anchor: anchorRect,
          panel: panelRect,
          viewport: { width: window.innerWidth, height: window.innerHeight },
        });
        if (!nextPlacement.visible) {
          hideNow();
          return;
        }
        setPlacement(nextPlacement);
      } else {
        setPlacement(null);
      }
      pendingRef.current = null;
      refreshedRef.current = false;
      setKeepInteractive(false);
      const cached = Boolean(peekPreviewImage(item.previewUrl));
      setError(!item.previewUrl);
      setLoaded(cached);
      // Do not mount the preview <img> until the debounced loader starts; doing
      // so while sweeping would trigger a request for every crossed thumbnail.
      setImageUrl(cached ? item.previewUrl : null);
      setLoading(Boolean(item.previewUrl));
      setActive(next);
    },
    [
      clearPrefetch,
      hideNow,
      panelRef,
      setActive,
      setError,
      setImageUrl,
      setLoaded,
      setLoading,
      setPlacement,
    ],
  );

  useEffect(() => {
    showRef.current = showNow;
  }, [showNow]);

  useEffect(() => {
    const intent = createHoverIntent({
      showDelay: 250,
      hideDelay: 80,
      onShow: () => {
        const pending = pendingRef.current;
        if (pending) showRef.current(pending.item, pending.anchor, "hover");
      },
      onHide: () => {
        if (activeRef.current?.mode === "hover") hideRef.current();
      },
    });
    intentRef.current = intent;
    return () => {
      intent.clear();
      intentRef.current = null;
      if (prefetchTimerRef.current) {
        clearTimeout(prefetchTimerRef.current);
        prefetchTimerRef.current = null;
      }
    };
  }, []);

  const activeItem = active?.item ?? null;
  useEffect(() => {
    if (!activeItem) return;
    const current = activeItem;
    const url = current.previewUrl;
    if (!url) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      loadPreviewImage(url)
        .then(() => {
          if (cancelled) return;
          setImageUrl(url);
          setLoaded(true);
          setLoading(false);
        })
        .catch(async () => {
          if (cancelled) return;
          if (refreshItem && !refreshedRef.current) {
            refreshedRef.current = true;
            try {
              const fresh = await refreshItem(current.id);
              if (cancelled) return;
              if (fresh?.previewUrl && fresh.previewUrl !== url) {
                clearPreviewImage(url);
                setImageUrl(null);
                setLoading(true);
                setLoaded(false);
                setError(false);
                setActive((existing) =>
                  existing && existing.item.id === current.id
                    ? {
                        ...existing,
                        item: {
                          ...existing.item,
                          previewUrl: fresh.previewUrl ?? null,
                          thumbUrl: fresh.thumbUrl ?? existing.item.thumbUrl,
                        },
                      }
                    : existing,
                );
                return;
              }
            } catch {
              // Fall through to the inline retry state.
            }
          }
          if (cancelled) return;
          setImageUrl(null);
          setError(true);
          setLoading(false);
        });
    }, PREVIEW_LOAD_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeItem,
    refreshItem,
    retryNonce,
    setActive,
    setError,
    setImageUrl,
    setLoaded,
    setLoading,
  ]);

  useEffect(() => {
    if (!active) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      hideNow();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [active, hideNow]);

  useEffect(() => {
    function hideOnInteraction() {
      if (activeRef.current) hideNow();
    }
    window.addEventListener("scroll", hideOnInteraction, true);
    window.addEventListener("dragstart", hideOnInteraction, true);
    dialogOpenRef.current = hasExternalDialog(panelRef.current);
    const observer = new MutationObserver((mutations) => {
      const affectsDialog = mutations.some((mutation) => {
        if (mutation.type === "attributes") {
          const target = mutation.target;
          if (!(target instanceof Element)) return false;
          return (
            target.matches('[role="dialog"]') ||
            Boolean(target.closest('[role="dialog"]')) ||
            Boolean(target.querySelector('[role="dialog"]'))
          );
        }
        if (mutation.type !== "childList") return false;
        for (const node of [...mutation.addedNodes, ...mutation.removedNodes]) {
          if (!(node instanceof Element)) continue;
          if (node.matches('[role="dialog"]') || node.querySelector('[role="dialog"]')) {
            return true;
          }
        }
        return false;
      });
      if (!affectsDialog) return;
      dialogOpenRef.current = hasExternalDialog(panelRef.current);
      if (dialogOpenRef.current && activeRef.current) hideNow();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state", "hidden", "open", "aria-hidden"],
    });
    return () => {
      window.removeEventListener("scroll", hideOnInteraction, true);
      window.removeEventListener("dragstart", hideOnInteraction, true);
      observer.disconnect();
    };
  }, [hideNow, panelRef]);

  const hoverEnter = useCallback(
    (item: PhotoPreviewItem, anchor: HTMLElement) => {
      pendingRef.current = { item, anchor };
      if (activeRef.current?.mode === "hover") {
        clearPrefetch();
        intentRef.current?.clear();
        showNow(item, anchor, "hover");
        return;
      }
      clearPrefetch();
      const url = item.previewUrl;
      if (url) {
        // Debounced prefetch: sweeping across a grid should not request every
        // preview, but a sustained hover warms the preview before the card opens.
        prefetchTimerRef.current = setTimeout(() => {
          prefetchTimerRef.current = null;
          void loadPreviewImage(url).catch(() => undefined);
        }, HOVER_PREFETCH_MS);
      }
      intentRef.current?.enter();
    },
    [clearPrefetch, showNow],
  );
  const hoverLeave = useCallback(() => {
    clearPrefetch();
    intentRef.current?.leave();
  }, [clearPrefetch]);
  const focusEnter = useCallback(
    (item: PhotoPreviewItem, anchor: HTMLElement) => {
      clearPrefetch();
      if (item.previewUrl) void loadPreviewImage(item.previewUrl).catch(() => undefined);
      intentRef.current?.clear();
      showNow(item, anchor, "focus");
    },
    [clearPrefetch, showNow],
  );
  const focusLeave = useCallback(() => {
    if (activeRef.current?.mode === "focus") {
      hideNow();
    }
  }, [hideNow]);
  const showPinned = useCallback(
    (item: PhotoPreviewItem, anchor: HTMLElement) => {
      clearPrefetch();
      if (item.previewUrl) void loadPreviewImage(item.previewUrl).catch(() => undefined);
      intentRef.current?.clear();
      showNow(item, anchor, "pinned");
    },
    [clearPrefetch, showNow],
  );
  const cancelHide = useCallback(() => {
    // Moving from the thumbnail into the card keeps it open.
    intentRef.current?.clear();
  }, []);

  const describedBy = useCallback((itemId: string) => {
    const current = activeRef.current;
    if (!current || current.item.id !== itemId) return undefined;
    return current.mode === "pinned" ? OVERLAY_ID : CARD_ID;
  }, []);
  const context = useMemo<PhotoPreviewContextValue>(
    () => ({
      hoverEnter,
      hoverLeave,
      focusEnter,
      focusLeave,
      showPinned,
      hide: hideNow,
      cancelHide,
      subscribe,
      describedBy,
    }),
    [
      cancelHide,
      describedBy,
      focusEnter,
      focusLeave,
      hideNow,
      hoverEnter,
      hoverLeave,
      showPinned,
      subscribe,
    ],
  );

  const quality = active
    ? (() => {
        const entry = dpiEntryForSize(active.item.dpi, currentSizeKey);
        return computePhotoQuality({
          dpi: entry.dpi,
          dpiStatus: entry.status,
          blurScore: active.item.blurScore,
          warnings: active.item.warnings,
          dpiGood,
          dpiCaution,
          sizeLabel: currentSizeLabel,
        });
      })()
    : null;
  const reasonKeyName = quality ? reasonKey(quality.reason) : null;
  const t = useCopy("editor");
  const reason = quality && reasonKeyName ? t(reasonKeyName, { size: currentSizeLabel }) : null;

  function retryPreview() {
    const url = active?.item.previewUrl;
    if (!url) return;
    setKeepInteractive(true);
    setImageUrl(null);
    setError(false);
    setLoaded(false);
    setLoading(true);
    refreshedRef.current = false;
    clearPreviewImage(url);
    setRetryNonce((value) => value + 1);
  }

  let card: ReactNode = null;
  if (active && quality) {
    if (active.mode === "pinned") {
      card = createPortal(
        <div id={OVERLAY_ID} className="fixed inset-0 z-[145]">
          <button
            type="button"
            className="absolute inset-0 bg-ink-950/55"
            aria-label={t("close")}
            onClick={hideNow}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("photoPreviewFor", {
              name: sanitizePhotoName(active.item.name) || t("photoPreview"),
            })}
            className={
              phoneOverlay
                ? "absolute inset-x-0 bottom-0 max-h-[86dvh] p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
                : "absolute inset-0 flex items-center justify-center p-4"
            }
          >
            <div
              className={
                phoneOverlay
                  ? "max-h-[84dvh] w-full overflow-hidden"
                  : "max-h-[88dvh] w-[min(92vw,420px)]"
              }
            >
              <PhotoPreviewCardContent
                item={active.item}
                quality={quality}
                imageUrl={imageUrl}
                loading={loading}
                loaded={loaded}
                error={error}
                onRetry={retryPreview}
                reason={reason}
                className="max-h-[84dvh] w-full"
              />
            </div>
            <button
              type="button"
              onClick={hideNow}
              className="mt-2 min-h-11 w-full rounded-full border border-line bg-surface-raised px-4 text-sm font-semibold text-ink-900 shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {t("close")}
            </button>
          </div>
        </div>,
        document.body,
      );
    } else if (placement?.visible) {
      card = createPortal(
        <div
          id={CARD_ID}
          role="tooltip"
          data-side={placement.side}
          style={{
            width: placement.width,
            height: placement.height,
            transform: `translate3d(${placement.x}px, ${placement.y}px, 0)`,
            contain: "layout style",
          }}
          className={
            (error || keepInteractive ? "pointer-events-auto" : "pointer-events-none") +
            " fixed left-0 top-0 z-[145] will-change-transform"
          }
          onPointerEnter={cancelHide}
          onFocusCapture={cancelHide}
          onPointerLeave={() => {
            setKeepInteractive(false);
            if (active.mode === "hover") hoverLeave();
          }}
        >
          <span
            aria-hidden="true"
            className={`absolute h-3 w-3 rotate-45 border border-line bg-surface-raised ${
              placement.side === "right"
                ? "-left-1.5 border-r-0 border-t-0"
                : "-right-1.5 border-b-0 border-l-0"
            }`}
            style={{
              top: 0,
              transform: `translateY(${Math.max(8, Math.min(placement.height - 20, placement.arrowY - 6))}px)`,
            }}
          />
          <PhotoPreviewCardContent
            item={active.item}
            quality={quality}
            imageUrl={imageUrl}
            loading={loading}
            loaded={loaded}
            error={error}
            onRetry={retryPreview}
            reason={reason}
            className="h-full w-full"
          />
        </div>,
        document.body,
      );
    }
  }

  return (
    <PhotoPreviewContext.Provider value={context}>
      <PreviewChildren>{children}</PreviewChildren>
      {card}
    </PhotoPreviewContext.Provider>
  );
}

interface TriggerProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  onDragStartCapture?: (event: DragEvent<HTMLButtonElement>) => void;
}

export function usePhotoPreviewTrigger(item: PhotoPreviewItem): {
  triggerProps: TriggerProps;
  hidePreview(): void;
  triggerRef: RefObject<HTMLButtonElement | null>;
} {
  const context = useContext(PhotoPreviewContext);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const touchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerFocusRef = useRef(false);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchActiveRef = useRef(false);
  const longPressedRef = useRef(false);
  const pointerFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const clearTouch = useCallback(() => {
    if (touchTimerRef.current) clearTimeout(touchTimerRef.current);
    touchTimerRef.current = null;
    cleanupRef.current?.();
    cleanupRef.current = null;
  }, []);

  useEffect(() => {
    if (!context) return;
    const syncDescribedBy = () => {
      const element = triggerRef.current;
      if (!element) return;
      const describedBy = context.describedBy(item.id);
      if (describedBy) element.setAttribute("aria-describedby", describedBy);
      else element.removeAttribute("aria-describedby");
    };
    syncDescribedBy();
    return context.subscribe(syncDescribedBy);
  }, [context, item.id]);

  useEffect(
    () => () => {
      clearTouch();
      if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
      if (pointerFocusTimerRef.current) clearTimeout(pointerFocusTimerRef.current);
    },
    [clearTouch],
  );

  if (!context) {
    return {
      triggerProps: {},
      hidePreview() {},
      triggerRef,
    };
  }

  function onPointerEnter(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "touch") return;
    context?.hoverEnter(item, event.currentTarget);
  }
  function onPointerLeave(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "touch") return;
    if (!longPressedRef.current) context?.hoverLeave();
  }
  function releasePointerFocusSoon() {
    if (pointerFocusTimerRef.current) clearTimeout(pointerFocusTimerRef.current);
    pointerFocusTimerRef.current = setTimeout(() => {
      pointerFocusTimerRef.current = null;
      pointerFocusRef.current = false;
    }, 300);
  }
  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (pointerFocusTimerRef.current) clearTimeout(pointerFocusTimerRef.current);
    pointerFocusTimerRef.current = null;
    pointerFocusRef.current = true;
    if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
    suppressClickRef.current = false;
    longPressedRef.current = false;
    if (event.pointerType === "mouse") return;
    clearTouch();
    touchActiveRef.current = event.pointerType === "touch";
    const startX = event.clientX;
    const startY = event.clientY;
    const target = event.currentTarget;
    const cancel = () => clearTouch();
    const move = (moveEvent: PointerEvent) => {
      if (
        Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > TOUCH_MOVE_TOLERANCE_PX
      ) {
        cancel();
      }
    };
    cleanupRef.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", cancel);
      window.removeEventListener("pointercancel", cancel);
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", cancel, { passive: true });
    window.addEventListener("pointercancel", cancel, { passive: true });
    touchTimerRef.current = setTimeout(() => {
      touchTimerRef.current = null;
      longPressedRef.current = true;
      suppressClickRef.current = true;
      touchActiveRef.current = false;
      context?.showPinned(item, target);
      if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = setTimeout(() => {
        suppressClickRef.current = false;
        longPressedRef.current = false;
      }, 1_000);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate?.(8);
      }
      cancel();
    }, LONG_PRESS_MS);
  }
  function onPointerUp() {
    clearTouch();
    touchActiveRef.current = false;
    // Focus can land just after pointerup in some browsers; keep pointer focus suppressed briefly.
    releasePointerFocusSoon();
  }
  function onPointerCancel() {
    clearTouch();
    touchActiveRef.current = false;
    releasePointerFocusSoon();
  }
  function onContextMenu(event: ReactMouseEvent<HTMLButtonElement>) {
    if (touchActiveRef.current || longPressedRef.current) event.preventDefault();
  }
  function onClickCapture(event: ReactMouseEvent<HTMLButtonElement>) {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    longPressedRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }
  function onFocus(event: FocusEvent<HTMLButtonElement>) {
    if (pointerFocusRef.current || longPressedRef.current) return;
    context?.focusEnter(item, event.currentTarget);
  }
  function onBlur() {
    // Allow pointer/focus to move into the retry button inside the card.
    window.setTimeout(() => {
      const card = document.getElementById(CARD_ID) ?? document.getElementById(OVERLAY_ID);
      if (card && card.contains(document.activeElement)) return;
      context?.focusLeave();
    }, 0);
  }
  function onDragStartCapture(event: DragEvent<HTMLButtonElement>) {
    context?.hide();
    if (touchActiveRef.current || longPressedRef.current) {
      event.preventDefault();
      return;
    }
  }

  return {
    triggerRef,
    triggerProps: {
      onPointerEnter,
      onPointerLeave,
      onPointerDown,
      onPointerUp,
      onPointerCancel,
      onContextMenu,
      onClickCapture,
      onFocus,
      onBlur,
      onDragStartCapture,
    },
    hidePreview: context.hide,
  };
}

export interface PhotoPreviewButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "onDragStart"
> {
  item: PhotoPreviewItem;
  children: ReactNode;
  onDragStart?: (event: DragEvent<HTMLButtonElement>) => void;
}

/**
 * Shared thumbnail button used by both the customer Images panel and the
 * admin sample-photo tray. Keeps existing click/drag behaviour and adds the
 * hover/focus/long-press preview controller.
 */
export function PhotoPreviewButton({
  item,
  children,
  onDragStart,
  onClick,
  ...props
}: PhotoPreviewButtonProps) {
  const { triggerProps, hidePreview, triggerRef } = usePhotoPreviewTrigger(item);
  const { onDragStartCapture, ...trigger } = triggerProps;
  return (
    <button
      ref={triggerRef}
      data-photo-preview-trigger={item.id}
      {...trigger}
      {...props}
      onDragStartCapture={(event) => {
        onDragStartCapture?.(event);
        if (event.defaultPrevented) return;
        hidePreview();
      }}
      onDragStart={(event) => {
        onDragStart?.(event);
      }}
      onClick={(event) => {
        if (event.defaultPrevented) return;
        onClick?.(event);
      }}
    >
      {children}
    </button>
  );
}
