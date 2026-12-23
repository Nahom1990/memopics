"use client";

import type { PhotoBookDocument } from "@photobook/document";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { useCopy } from "@/components/client-copy";

import { documentFontFaceCss, loadDocumentFonts } from "../editor/editor-fonts";
import { useMediaQuery } from "../editor/use-media-query";
import { evictImage, imageCacheSizes } from "../editor/use-image";
import { BoundedImageCache } from "./cache";
import {
  BOOK_VIEWER_CONFIG,
  bindingProfile,
  stagePixelRatio,
  viewerCssVariables,
  type ViewerBinding,
} from "./config";
import {
  clampViewerZoom,
  dragDecision,
  dragOffsetPx,
  fitViewSize,
  isHorizontalSwipe,
  panViewerBy,
  pinchMetrics,
  resetZoomState,
  zoomViewerAt,
  type ZoomState,
} from "./drag";
import {
  bookGeometry,
  bookShiftMm,
  edgeStackThicknessMm,
  fitBookToStage,
  type FittedBook,
} from "./geometry";
import {
  buildViewerEntries,
  contentSummaryForSpread,
  entryForState,
  photoIdsForEntry,
  preloadEntries,
  type ViewerEntry,
} from "./page-source";
import { shadowForState } from "./shadows";
import { PageFace } from "./spread-view";
import {
  applyViewerAction,
  clampViewerState,
  createViewerMachine,
  describeViewerState,
  totalInteriorPages,
  totalViewerStates,
  viewerStateIndex,
  type ViewerAction,
  type ViewerState,
  type ViewerTransition,
} from "./state-machine";
import styles from "./book-viewer.module.css";

export interface BookViewerMetrics {
  state: string;
  transition: string;
  motionMode: "3d" | "reduced" | "instant";
  binding: ViewerBinding;
  pagesPerSpread: number;
  totalPages: number;
  totalStates: number;
  stateIndex: number;
  pageWidthPx: number;
  pageHeightPx: number;
  spreadWidthPx: number;
  shiftPx: number;
  shiftMm: number;
  cacheSize: number;
  cacheLimit: number;
  imageCacheTotal: number;
  renderedPageFaces: number;
}

export interface BookViewerTestHook {
  instant?: boolean;
  durations?: Partial<Record<"open" | "close" | "spread" | "jump" | "reduced", number>>;
  getMetrics?: () => BookViewerMetrics;
}

declare global {
  interface Window {
    __LUMA_BOOK_VIEWER__?: BookViewerTestHook;
  }
}

export interface BookViewerProps {
  document: PhotoBookDocument;
  photos: Record<string, string | null>;
  title: string;
  onClose: () => void;
  actions?: ReactNode;
  /** Kept for callers that used the old preview; the viewer always starts closed. */
  startClosed?: boolean;
  footer?: ReactNode;
  /** Storefront flip-through uses the same front/spread/back sequence. */
  storefront?: boolean;
  /** Ask the editor to refresh a photo URL after a load failure. */
  refreshPhoto?: (id: string) => Promise<string | null | void>;
}

type ViewerStyle = CSSProperties & Record<`--${string}`, string | number>;

interface StageSize {
  width: number;
  height: number;
}

interface VisiblePage {
  entry: ViewerEntry;
  face: "front" | "back" | "left" | "right" | "single";
  left: number;
  role: string;
  cover: boolean;
}

interface LeafSpec {
  className: string;
  hinge: "left" | "right";
  left: number;
  front: { entry: ViewerEntry; face: VisiblePage["face"] };
  back: { entry: ViewerEntry; face: VisiblePage["face"] } | null;
}

const ZERO_SIZE: StageSize = { width: 0, height: 0 };

function useElementSize(ref: RefObject<HTMLElement | null>): StageSize {
  const [size, setSize] = useState<StageSize>(ZERO_SIZE);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const update = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      setSize((current) =>
        Math.abs(current.width - rect.width) < 0.5 && Math.abs(current.height - rect.height) < 0.5
          ? current
          : { width: rect.width, height: rect.height },
      );
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}

function useTestHook(): BookViewerTestHook | undefined {
  if (typeof window === "undefined") return undefined;
  return window.__LUMA_BOOK_VIEWER__;
}

function durationsFor(
  mode: BookViewerMetrics["motionMode"],
  hook: BookViewerTestHook | undefined,
): Record<"open" | "close" | "spread" | "jump" | "reduced", number> {
  const motion = BOOK_VIEWER_CONFIG.motion;
  const base = {
    open: hook?.durations?.open ?? motion.openMs,
    close: hook?.durations?.close ?? motion.closeMs,
    spread: hook?.durations?.spread ?? motion.spreadFlipMs,
    jump: hook?.durations?.jump ?? motion.jumpMs,
    reduced: hook?.durations?.reduced ?? motion.reducedMotionMs,
  };
  if (mode === "instant") return { open: 0, close: 0, spread: 0, jump: 0, reduced: 0 };
  if (mode === "reduced") {
    return {
      open: base.reduced,
      close: base.reduced,
      spread: base.reduced,
      jump: base.reduced,
      reduced: base.reduced,
    };
  }
  return base;
}

function transitionDuration(
  transition: ViewerTransition | null,
  mode: BookViewerMetrics["motionMode"],
  durations: ReturnType<typeof durationsFor>,
): number {
  if (!transition || mode === "instant") return 0;
  if (mode === "reduced") return durations.reduced;
  if (transition.flip === "cover-open" || transition.flip === "back-open") return durations.open;
  if (transition.flip === "cover-close" || transition.flip === "back-close") return durations.close;
  if (transition.flip === "spread-forward" || transition.flip === "spread-backward") {
    return durations.spread;
  }
  return durations.jump;
}

function shiftDuration(
  transition: ViewerTransition | null,
  mode: BookViewerMetrics["motionMode"],
  durations: ReturnType<typeof durationsFor>,
): number {
  if (!transition || mode === "instant" || mode === "reduced") return 0;
  if (transition.flip === "spread-forward" || transition.flip === "spread-backward") return 0;
  if (transition.flip === "jump") return durations.jump;
  return transition.kind === "open" ? durations.open : durations.close;
}

function stateDataValue(state: ViewerState): string {
  if (state.kind === "spread") return `spread-${state.index}`;
  return state.kind;
}

function labelForEntry(
  t: ReturnType<typeof useCopy>,
  entry: ViewerEntry,
  document: PhotoBookDocument,
): string {
  const descriptor = describeViewerState(entry.state, document.spreads);
  return t(descriptor.labelKey, descriptor.labelValues);
}

function summaryForEntry(
  t: ReturnType<typeof useCopy>,
  document: PhotoBookDocument,
  entry: ViewerEntry,
): string {
  const summary = contentSummaryForSpread(document, entry.spread, entry.face);
  const parts = summary.texts
    .slice(0, 2)
    .map((text) => (text.length > 72 ? `${text.slice(0, 71).trimEnd()}…` : text));
  if (summary.photoCount > 0) parts.push(t("photoCount", { count: summary.photoCount }));
  if (parts.length === 0) return t("previewPageEmpty");
  return parts.join(" · ");
}

function bindingLabel(t: ReturnType<typeof useCopy>, binding: ViewerBinding): string {
  if (binding === "hardcover") return t("previewBindingHardcover");
  if (binding === "wireo") return t("previewBindingWireo");
  return t("previewLayflat");
}

function iconFor(direction: "previous" | "next"): ReactNode {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      {direction === "previous" ? <path d="M15 5l-7 7 7 7" /> : <path d="M9 5l7 7-7 7" />}
    </svg>
  );
}

function fullscreenIcon(active: boolean): ReactNode {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      {active ? (
        <>
          <path d="M9 4v5H4" />
          <path d="M15 4v5h5" />
          <path d="M9 20v-5H4" />
          <path d="M15 20v-5h5" />
        </>
      ) : (
        <>
          <path d="M4 9V4h5" />
          <path d="M20 9V4h-5" />
          <path d="M4 15v5h5" />
          <path d="M20 15v5h-5" />
        </>
      )}
    </svg>
  );
}

function zoomIcon(): ReactNode {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5L21 21M7.5 10.5h6M10.5 7.5v6" />
    </svg>
  );
}

export function BookViewer({
  document: book,
  photos,
  title,
  onClose,
  actions,
  footer,
  refreshPhoto,
}: BookViewerProps) {
  const t = useCopy("editor");
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const hook = useTestHook();
  const instant = hook?.instant === true;
  const motionMode: BookViewerMetrics["motionMode"] = instant
    ? "instant"
    : reducedMotion
      ? "reduced"
      : "3d";
  const durationOverrides = hook?.durations;
  const durations = useMemo(
    () => durationsFor(motionMode, hook),
    // The hook object is a stable test singleton; only its duration override matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [motionMode, durationOverrides],
  );

  const spreadCount = book.spreads.length;
  const [mounted, setMounted] = useState(false);
  const [rawMachine, setMachine] = useState(() => createViewerMachine(spreadCount));
  const machine = useMemo(() => {
    if (rawMachine.spreadCount === spreadCount) return rawMachine;
    return {
      ...rawMachine,
      spreadCount,
      state: clampViewerState(rawMachine.state, spreadCount),
      transition: null,
    };
  }, [rawMachine, spreadCount]);
  const [fontsReadyFor, setFontsReadyFor] = useState<PhotoBookDocument | null>(null);
  const fontsReady = fontsReadyFor === book;
  const [overrides, setOverrides] = useState<Record<string, string | null>>({});
  const [cacheTick, setCacheTick] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);
  const [slowKey, setSlowKey] = useState<string | null>(null);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [rotateHint, setRotateHint] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [interacting, setInteracting] = useState(false);
  const [zoomView, setZoomView] = useState<ZoomState>(() => resetZoomState());

  const dialogRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const stageInnerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const labelButtonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const zoomRef = useRef<ZoomState>(zoomView);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ distance: number } | null>(null);
  const gestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const ignoreDblClickUntilRef = useRef(0);
  const refreshedIdsRef = useRef(new Set<string>());
  const [cache] = useState(() => new BoundedImageCache({ onEvict: evictImage }));
  const stageSize = useElementSize(stageInnerRef);

  const geometry = useMemo(() => bookGeometry(book), [book]);
  const entries = useMemo(() => buildViewerEntries(book), [book]);
  const totalStates = totalViewerStates(spreadCount);
  const stateIndex = viewerStateIndex(machine.state, spreadCount);
  const descriptor = describeViewerState(machine.state, book.spreads);
  const currentLabel = t(descriptor.labelKey, descriptor.labelValues);
  const liveText = t(descriptor.liveKey, descriptor.liveValues);
  const transition = machine.transition;
  const currentEntry = entries[stateIndex] ?? entries[0]!;
  const fromEntry = transition ? entryForState(entries, transition.from, spreadCount) : null;
  const totalPages = totalInteriorPages(book.spreads);
  const profile = bindingProfile(geometry.binding);
  const shadow = shadowForState(machine.state, geometry.binding);

  const compact =
    stageSize.width > 0 && stageSize.width <= BOOK_VIEWER_CONFIG.viewport.compactMaxWidthPx;
  const paddingPx = compact
    ? BOOK_VIEWER_CONFIG.viewport.compactPaddingPx
    : BOOK_VIEWER_CONFIG.viewport.paddingPx;
  const fitted = useMemo<FittedBook | null>(() => {
    if (stageSize.width < 1 || stageSize.height < 1) return null;
    return fitBookToStage({
      viewportWidth: stageSize.width,
      viewportHeight: stageSize.height,
      paddingPx,
      geometry,
      maxPageWidthPx: BOOK_VIEWER_CONFIG.geometry.maxPageWidthPx,
    });
  }, [geometry, paddingPx, stageSize.height, stageSize.width]);

  const shiftMm = bookShiftMm(machine.state, geometry.trimWidthMm, geometry.pagesPerSpread);
  const shiftPx =
    fitted && geometry.trimWidthMm > 0 ? (shiftMm / geometry.trimWidthMm) * fitted.pageWidthPx : 0;
  const stackDepthMm = edgeStackThicknessMm(totalPages, geometry.binding);
  const stackDepthPx =
    fitted && geometry.trimHeightMm > 0
      ? (stackDepthMm / geometry.trimHeightMm) * fitted.pageHeightPx
      : 0;
  const pagePixelRatio = stagePixelRatio();
  const viewStateKind = machine.state.kind;
  const viewSize = useMemo(
    () =>
      fitted
        ? fitViewSize({
            pageWidthPx: fitted.pageWidthPx,
            pageHeightPx: fitted.pageHeightPx,
            spreadWidthPx: viewStateKind === "spread" ? fitted.spreadWidthPx : fitted.pageWidthPx,
          })
        : { width: 1, height: 1 },
    [fitted, viewStateKind],
  );

  const photoUrl = useCallback(
    (id: string) => overrides[id] ?? photos[id] ?? null,
    [overrides, photos],
  );
  const idByUrl = useMemo(() => {
    const map = new Map<string, string>();
    for (const [id, url] of Object.entries(photos)) {
      if (url && !map.has(url)) map.set(url, id);
    }
    for (const [id, url] of Object.entries(overrides)) {
      if (url && !map.has(url)) map.set(url, id);
    }
    return map;
  }, [overrides, photos]);

  const currentPhotoIds = useMemo(() => {
    const ids = new Set(photoIdsForEntry(book, currentEntry));
    if (fromEntry) {
      for (const id of photoIdsForEntry(book, fromEntry)) ids.add(id);
    }
    return [...ids];
  }, [book, currentEntry, fromEntry]);
  const currentUrls = useMemo(
    () => currentPhotoIds.map(photoUrl).filter((url): url is string => Boolean(url)),
    [currentPhotoIds, photoUrl],
  );
  const preloadWindow = useMemo(
    () => preloadEntries(entries, machine.state, spreadCount, BOOK_VIEWER_CONFIG.preload.radius),
    [entries, machine.state, spreadCount],
  );
  const orderedPreloadEntries = useMemo(() => {
    const ordered: ViewerEntry[] = [currentEntry];
    if (fromEntry && fromEntry.id !== currentEntry.id) ordered.push(fromEntry);
    for (const entry of preloadWindow) {
      if (!ordered.some((existing) => existing.id === entry.id)) ordered.push(entry);
    }
    return ordered;
  }, [currentEntry, fromEntry, preloadWindow]);
  const preloadUrls = useMemo(() => {
    const urls: string[] = [];
    const seen = new Set<string>();
    for (const entry of orderedPreloadEntries) {
      for (const id of photoIdsForEntry(book, entry)) {
        const url = photoUrl(id);
        if (url && !seen.has(url)) {
          seen.add(url);
          urls.push(url);
        }
      }
    }
    return urls;
  }, [book, orderedPreloadEntries, photoUrl]);
  const preloadKey = orderedPreloadEntries.map((entry) => entry.id).join("|");
  const preloadUrlKey = preloadUrls.join("|");

  useEffect(() => cache.subscribe(() => setCacheTick((tick) => tick + 1)), [cache]);
  useEffect(() => () => cache.clear(), [cache]);

  useEffect(() => {
    let cancelled = false;
    void loadDocumentFonts(book)
      .catch(() => undefined)
      .then(() => {
        if (!cancelled) setFontsReadyFor(book);
      });
    return () => {
      cancelled = true;
    };
  }, [book]);

  useEffect(() => {
    if (!fontsReady || preloadUrls.length === 0) return;
    cache.preload(preloadUrls, currentUrls);
  }, [cache, currentUrls, fontsReady, preloadKey, preloadUrlKey, preloadUrls]);

  const statuses = useMemo(() => {
    void cacheTick;
    return currentUrls.map((url) => ({ url, status: cache.status(url) }));
  }, [cache, cacheTick, currentUrls]);
  const errorUrls = statuses.filter((entry) => entry.status === "error").map((entry) => entry.url);
  const loadingUrls = statuses
    .filter((entry) => entry.status === "loading" || entry.status === "idle")
    .map((entry) => entry.url);
  const errorKey = errorUrls.join("|");
  const loadingKey = loadingUrls.join("|");
  const slowVisible = loadingKey.length > 0 && slowKey === loadingKey;

  useEffect(() => {
    if (loadingUrls.length === 0) return;
    const timer = window.setTimeout(
      () => setSlowKey(loadingKey),
      BOOK_VIEWER_CONFIG.viewport.slowPageDelayMs,
    );
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingKey]);

  useEffect(() => {
    if (!refreshPhoto || errorUrls.length === 0) return;
    for (const url of errorUrls) {
      const id = idByUrl.get(url);
      if (!id || refreshedIdsRef.current.has(id)) continue;
      refreshedIdsRef.current.add(id);
      void Promise.resolve(refreshPhoto(id))
        .then((next) => {
          if (!next) return;
          setOverrides((current) => (current[id] === next ? current : { ...current, [id]: next }));
        })
        .catch(() => undefined);
    }
  }, [errorKey, errorUrls, idByUrl, refreshPhoto]);

  const retry = useCallback(() => {
    for (const url of errorUrls) {
      const id = idByUrl.get(url);
      if (id) refreshedIdsRef.current.delete(id);
      cache.retry(url, currentUrls);
    }
    setRetryNonce((nonce) => nonce + 1);
    setCacheTick((tick) => tick + 1);
  }, [cache, currentUrls, errorUrls, idByUrl]);

  const applyAction = useCallback(
    (action: ViewerAction) => {
      if (action.type !== "finish") {
        zoomRef.current = resetZoomState();
        setZoomView(resetZoomState());
      }
      setMachine((current) => {
        const normalized =
          current.spreadCount === spreadCount
            ? current
            : {
                ...current,
                spreadCount,
                state: clampViewerState(current.state, spreadCount),
                transition: null,
              };
        return applyViewerAction(normalized, action, {
          pageWidthMm: geometry.trimWidthMm,
          pagesPerSpread: geometry.pagesPerSpread,
        });
      });
    },
    [geometry.pagesPerSpread, geometry.trimWidthMm, spreadCount],
  );
  const goNext = useCallback(() => applyAction({ type: "next" }), [applyAction]);
  const goPrevious = useCallback(() => applyAction({ type: "previous" }), [applyAction]);
  const goTo = useCallback(
    (state: ViewerState) => applyAction({ type: "go", state }),
    [applyAction],
  );

  useEffect(() => {
    if (!transition) return;
    const duration = transitionDuration(transition, motionMode, durations);
    const timer = window.setTimeout(
      () => applyAction({ type: "finish", id: transition.id }),
      Math.max(0, duration) + 8,
    );
    return () => window.clearTimeout(timer);
  }, [applyAction, durations, motionMode, transition]);

  const applyZoom = useCallback((next: ZoomState) => {
    zoomRef.current = next;
    setZoomView(next);
  }, []);

  const toggleZoomAt = useCallback(
    (clientX: number, clientY: number) => {
      const current = zoomRef.current;
      if (current.zoom > BOOK_VIEWER_CONFIG.zoom.min) {
        applyZoom(resetZoomState());
        return;
      }
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return;
      const next = zoomViewerAt({
        viewport: stageSize,
        viewSize,
        point: { x: clientX - rect.left, y: clientY - rect.top },
        zoom: current.zoom,
        pan: current.pan,
        nextZoom: BOOK_VIEWER_CONFIG.zoom.doubleTapScale,
      });
      applyZoom(next);
    },
    [applyZoom, stageSize, viewSize],
  );

  const toggleFullscreen = useCallback(async () => {
    const host = dialogRef.current;
    if (!host) return;
    try {
      if (globalThis.document.fullscreenElement) {
        await globalThis.document.exitFullscreen();
      } else if (host.requestFullscreen) {
        await host.requestFullscreen();
      }
    } catch {
      // Fullscreen can be blocked by the embedding browser; the button stays usable.
    }
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(globalThis.document.fullscreenElement));
    globalThis.document.addEventListener("fullscreenchange", onChange);
    return () => globalThis.document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    previousFocusRef.current = globalThis.document.activeElement as HTMLElement | null;
    // Portals need a client document; this only runs once after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    return () => {
      const previous = previousFocusRef.current;
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    if (!mounted) return;
    closeRef.current?.focus();
    const body = globalThis.document.body;
    const overflow = body.style.overflow;
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = overflow;
    };
  }, [mounted]);

  const dismissRotateHint = useCallback(() => {
    setRotateHint(false);
    try {
      globalThis.localStorage?.setItem(BOOK_VIEWER_CONFIG.rotateHintStorageKey, "1");
    } catch {
      // Storage can be unavailable in private contexts.
    }
  }, []);

  useEffect(() => {
    if (!mounted) return;
    let seen = false;
    try {
      seen = globalThis.localStorage?.getItem(BOOK_VIEWER_CONFIG.rotateHintStorageKey) === "1";
    } catch {
      seen = false;
    }
    const narrow = window.matchMedia(
      `(max-width: ${BOOK_VIEWER_CONFIG.viewport.narrowPortraitMaxWidthPx}px) and (orientation: portrait)`,
    ).matches;
    if (seen || !narrow) return;
    // The one-time hint depends on matchMedia/localStorage and is client-only.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRotateHint(true);
    try {
      globalThis.localStorage?.setItem(BOOK_VIEWER_CONFIG.rotateHintStorageKey, "1");
    } catch {
      // Ignore storage failures; the hint still dismisses for this session.
    }
    const timer = window.setTimeout(
      () => setRotateHint(false),
      BOOK_VIEWER_CONFIG.viewport.rotateHintMs,
    );
    return () => window.clearTimeout(timer);
  }, [mounted]);

  const closeJump = useCallback(() => {
    setJumpOpen(false);
    window.requestAnimationFrame(() => labelButtonRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!jumpOpen) return;
    const selected =
      popoverRef.current?.querySelector<HTMLElement>('[aria-current="true"]') ??
      popoverRef.current?.querySelector<HTMLElement>("button");
    selected?.focus();
  }, [jumpOpen]);

  const focusables = useCallback((): HTMLElement[] => {
    const host = jumpOpen ? popoverRef.current : dialogRef.current;
    if (!host) return [];
    return Array.from(
      host.querySelectorAll<HTMLElement>(
        'button:not([disabled]):not([tabindex="-1"]), a[href]:not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => !element.closest('[aria-hidden="true"]'));
  }, [jumpOpen]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!mounted) return;
      if (event.key === "Tab") {
        const items = focusables();
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        const active = globalThis.document.activeElement;
        const scope = jumpOpen ? popoverRef.current : dialogRef.current;
        if (event.shiftKey && (active === first || !scope?.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || !scope?.contains(active))) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        if (jumpOpen) closeJump();
        else onClose();
        return;
      }
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"]')
      ) {
        return;
      }
      if (jumpOpen) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        goNext();
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        goPrevious();
      } else if (event.key === "Home") {
        event.preventDefault();
        goTo({ kind: "front" });
      } else if (event.key === "End") {
        event.preventDefault();
        goTo({ kind: "back" });
      } else if (event.key === " " || event.key === "Spacebar") {
        if (target?.closest?.('button, a, [role="button"]')) return;
        event.preventDefault();
        if (event.shiftKey) goPrevious();
        else goNext();
      }
    }
    globalThis.document.addEventListener("keydown", onKeyDown);
    return () => globalThis.document.removeEventListener("keydown", onKeyDown);
  }, [closeJump, focusables, goNext, goPrevious, goTo, jumpOpen, mounted, onClose]);

  const edgeClick = useCallback(
    (clientX: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width < 1) return;
      const ratio = (clientX - rect.left) / rect.width;
      if (ratio <= 0.14) goPrevious();
      else if (ratio >= 0.86) goNext();
    },
    [goNext, goPrevious],
  );

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button, a, input")) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setInteracting(true);
    if (pointersRef.current.size === 1) {
      gestureRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startTime: performance.now(),
        lastX: event.clientX,
        lastY: event.clientY,
        moved: false,
      };
      pinchRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const [first, second] = [...pointersRef.current.values()];
      if (first && second) {
        pinchRef.current = { distance: pinchMetrics(first, second).distance };
      }
      gestureRef.current = null;
      setDragging(false);
      setDragOffset(0);
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointersRef.current.size >= 2) {
      const [first, second] = [...pointersRef.current.values()];
      if (!first || !second) return;
      const metrics = pinchMetrics(first, second);
      const previous = pinchRef.current;
      if (previous && previous.distance > 0) {
        const ratio = metrics.distance / previous.distance;
        if (Math.abs(ratio - 1) > 0.002) {
          const rect = stageRef.current?.getBoundingClientRect();
          const current = zoomRef.current;
          const next = zoomViewerAt({
            viewport: stageSize,
            viewSize,
            point: {
              x: metrics.center.x - (rect?.left ?? 0),
              y: metrics.center.y - (rect?.top ?? 0),
            },
            zoom: current.zoom,
            pan: current.pan,
            nextZoom: clampViewerZoom(current.zoom * ratio),
          });
          applyZoom(next);
        }
      }
      pinchRef.current = { distance: metrics.distance };
      setInteracting(true);
      return;
    }

    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - gesture.startX;
    const deltaY = event.clientY - gesture.startY;
    if (!gesture.moved && Math.hypot(deltaX, deltaY) > 6) gesture.moved = true;

    if (zoomRef.current.zoom > BOOK_VIEWER_CONFIG.zoom.min) {
      const current = zoomRef.current;
      const nextPan = panViewerBy({
        viewport: stageSize,
        viewSize,
        zoom: current.zoom,
        pan: current.pan,
        deltaX: event.clientX - gesture.lastX,
        deltaY: event.clientY - gesture.lastY,
      });
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
      applyZoom({ zoom: current.zoom, pan: nextPan });
      return;
    }

    if (gesture.moved) {
      setDragging(true);
      setDragOffset(dragOffsetPx(deltaX, fitted?.pageWidthPx ?? 0));
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size === 1) {
      const [remaining] = [...pointersRef.current.values()];
      if (remaining) {
        gestureRef.current = {
          pointerId: [...pointersRef.current.keys()][0]!,
          startX: remaining.x,
          startY: remaining.y,
          startTime: performance.now(),
          lastX: remaining.x,
          lastY: remaining.y,
          moved: false,
        };
      }
      pinchRef.current = null;
      return;
    }
    if (pointersRef.current.size > 0) return;

    const gesture = gestureRef.current;
    const wasPinching = pinchRef.current !== null;
    pinchRef.current = null;
    gestureRef.current = null;
    setInteracting(false);
    setDragging(false);
    setDragOffset(0);
    if (!gesture) return;

    const deltaX = event.clientX - gesture.startX;
    const deltaY = event.clientY - gesture.startY;
    const elapsed = performance.now() - gesture.startTime;
    if (gesture.moved || wasPinching) {
      if (
        !wasPinching &&
        zoomRef.current.zoom <= BOOK_VIEWER_CONFIG.zoom.min &&
        isHorizontalSwipe(deltaX, deltaY)
      ) {
        const decision = dragDecision({
          deltaX,
          elapsedMs: elapsed,
          spanPx: fitted?.pageWidthPx ?? 0,
        });
        if (decision === "next") goNext();
        else if (decision === "previous") goPrevious();
      }
      return;
    }

    const now = performance.now();
    const lastTap = lastTapRef.current;
    if (event.pointerType === "touch") {
      if (
        lastTap &&
        now - lastTap.time <= BOOK_VIEWER_CONFIG.zoom.doubleTapWindowMs &&
        Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <=
          BOOK_VIEWER_CONFIG.zoom.doubleTapDistancePx
      ) {
        lastTapRef.current = null;
        ignoreDblClickUntilRef.current = now + 500;
        toggleZoomAt(event.clientX, event.clientY);
        return;
      }
      lastTapRef.current = { time: now, x: event.clientX, y: event.clientY };
    }
    if (zoomRef.current.zoom > BOOK_VIEWER_CONFIG.zoom.min) return;
    edgeClick(event.clientX);
  }

  function onPointerCancel() {
    pointersRef.current.clear();
    gestureRef.current = null;
    pinchRef.current = null;
    setDragging(false);
    setDragOffset(0);
    setInteracting(false);
  }

  useEffect(() => {
    const api = (window.__LUMA_BOOK_VIEWER__ ??= {});
    api.getMetrics = () => ({
      state: stateDataValue(machine.state),
      transition: transition?.flip ?? "none",
      motionMode,
      binding: geometry.binding,
      pagesPerSpread: geometry.pagesPerSpread,
      totalPages,
      totalStates,
      stateIndex,
      pageWidthPx: fitted?.pageWidthPx ?? 0,
      pageHeightPx: fitted?.pageHeightPx ?? 0,
      spreadWidthPx: fitted?.spreadWidthPx ?? 0,
      shiftPx,
      shiftMm,
      cacheSize: cache.size,
      cacheLimit: cache.limit,
      imageCacheTotal: imageCacheSizes().total,
      renderedPageFaces: fitted
        ? (machine.state.kind === "spread" ? geometry.pagesPerSpread : 1) +
          (transition && motionMode === "3d" ? 2 : 0)
        : 0,
    });
    return () => {
      if (api.getMetrics) delete api.getMetrics;
    };
  }, [
    cache,
    cacheTick,
    fitted,
    geometry.binding,
    geometry.pagesPerSpread,
    machine.state,
    motionMode,
    shiftMm,
    shiftPx,
    stateIndex,
    totalPages,
    totalStates,
    transition,
  ]);

  const pageWidth = fitted?.pageWidthPx ?? 0;
  const pageHeight = fitted?.pageHeightPx ?? 0;
  const spreadWidth = fitted?.spreadWidthPx ?? 0;
  const twoPage = geometry.pagesPerSpread === 2;
  const bindingClass =
    geometry.binding === "hardcover"
      ? styles.bindingHardcover
      : geometry.binding === "layflat"
        ? styles.bindingLayflat
        : styles.bindingWireo;
  const stackClass =
    geometry.binding === "hardcover"
      ? styles.hardcoverPageStack
      : geometry.binding === "layflat"
        ? styles.layflatPageStack
        : styles.wireoNoStack;
  const visibleWidth = machine.state.kind === "spread" ? spreadWidth : pageWidth;
  const groundStyle: CSSProperties = {
    width: visibleWidth,
    height: Math.max(18, pageHeight * 0.16),
    top: `calc(50% + ${pageHeight / 2 + shadow.groundYOffsetPx}px)`,
  };
  const contactStyle: CSSProperties = {
    width: visibleWidth,
    height: shadow.contactHeightPx,
    top: `calc(50% + ${pageHeight / 2 + shadow.contactYOffsetPx}px)`,
  };

  const transition3d = motionMode === "3d" ? transition : null;
  const basePages: VisiblePage[] = [];
  const coverCloseBase = transition3d?.flip === "cover-close" && fromEntry?.kind === "spread";
  const backCloseBase = transition3d?.flip === "back-close" && fromEntry?.kind === "spread";
  if (coverCloseBase && fromEntry) {
    if (twoPage) {
      basePages.push({ entry: fromEntry, face: "left", left: 0, role: "base-left", cover: false });
      basePages.push({
        entry: fromEntry,
        face: "right",
        left: pageWidth,
        role: "base-right",
        cover: false,
      });
    } else {
      basePages.push({
        entry: fromEntry,
        face: "single",
        left: 0,
        role: "base-single",
        cover: false,
      });
    }
  } else if (backCloseBase && fromEntry) {
    // The outgoing right page is carried by the leaf, so only the stationary
    // left page stays underneath as the back cover closes over it.
    if (twoPage) {
      basePages.push({ entry: fromEntry, face: "left", left: 0, role: "base-left", cover: false });
    } else {
      basePages.push({
        entry: fromEntry,
        face: "single",
        left: 0,
        role: "base-single",
        cover: false,
      });
    }
  } else if (machine.state.kind === "spread") {
    if (transition3d?.flip === "back-open" && currentEntry) {
      // The incoming right page is carried by the leaf; only the incoming left
      // page sits underneath while the back cover opens to the right.
      if (twoPage) {
        basePages.push({
          entry: currentEntry,
          face: "left",
          left: 0,
          role: "base-left",
          cover: false,
        });
      } else {
        basePages.push({
          entry: currentEntry,
          face: "single",
          left: 0,
          role: "base-single",
          cover: false,
        });
      }
    } else if (transition3d?.flip === "spread-forward" && fromEntry) {
      if (twoPage) {
        basePages.push({
          entry: fromEntry,
          face: "left",
          left: 0,
          role: "base-left",
          cover: false,
        });
        basePages.push({
          entry: currentEntry,
          face: "right",
          left: pageWidth,
          role: "base-right",
          cover: false,
        });
      } else {
        basePages.push({
          entry: fromEntry,
          face: "single",
          left: 0,
          role: "base-single",
          cover: false,
        });
      }
    } else if (transition3d?.flip === "spread-backward" && fromEntry) {
      if (twoPage) {
        basePages.push({
          entry: currentEntry,
          face: "left",
          left: 0,
          role: "base-left",
          cover: false,
        });
        basePages.push({
          entry: fromEntry,
          face: "right",
          left: pageWidth,
          role: "base-right",
          cover: false,
        });
      } else {
        basePages.push({
          entry: fromEntry,
          face: "single",
          left: 0,
          role: "base-single",
          cover: false,
        });
      }
    } else if (twoPage) {
      basePages.push({
        entry: currentEntry,
        face: "left",
        left: 0,
        role: "target-left",
        cover: false,
      });
      basePages.push({
        entry: currentEntry,
        face: "right",
        left: pageWidth,
        role: "target-right",
        cover: false,
      });
    } else {
      basePages.push({
        entry: currentEntry,
        face: "single",
        left: 0,
        role: "target-single",
        cover: false,
      });
    }
  } else {
    const isBack = machine.state.kind === "back";
    basePages.push({
      entry: currentEntry,
      face: isBack ? "back" : "front",
      left: twoPage && !isBack ? pageWidth : 0,
      role: isBack ? "closed-back" : "closed-front",
      cover: true,
    });
  }
  const baseIsSpread = basePages.length > 1 || machine.state.kind === "spread";

  const sideFace = (side: "left" | "right"): VisiblePage["face"] => (twoPage ? side : "single");

  let leaf: LeafSpec | null = null;
  if (transition3d && fromEntry) {
    const rightLeafLeft = twoPage ? pageWidth : 0;
    if (transition3d.flip === "cover-open") {
      leaf = {
        className: styles.leafOpen ?? "",
        hinge: "left",
        left: rightLeafLeft,
        front: { entry: fromEntry, face: fromEntry.face ?? "front" },
        back: { entry: currentEntry, face: sideFace("left") },
      };
    } else if (transition3d.flip === "back-open") {
      leaf = {
        className: styles.leafClose ?? "",
        hinge: "left",
        left: rightLeafLeft,
        front: { entry: currentEntry, face: sideFace("right") },
        back: { entry: fromEntry, face: "back" },
      };
    } else if (transition3d.flip === "cover-close") {
      leaf = {
        className: styles.leafClose ?? "",
        hinge: "left",
        left: rightLeafLeft,
        front: { entry: currentEntry, face: "front" },
        back: { entry: fromEntry, face: sideFace("left") },
      };
    } else if (transition3d.flip === "back-close") {
      leaf = {
        className: styles.leafOpen ?? "",
        hinge: "left",
        left: rightLeafLeft,
        front: { entry: fromEntry, face: sideFace("right") },
        back: { entry: currentEntry, face: "back" },
      };
    } else if (transition3d.flip === "spread-forward") {
      leaf = {
        className: styles.leafForward ?? "",
        hinge: "left",
        left: rightLeafLeft,
        front: { entry: fromEntry, face: sideFace("right") },
        back: { entry: currentEntry, face: sideFace("left") },
      };
    } else if (transition3d.flip === "spread-backward") {
      leaf = {
        className: styles.leafBackward ?? "",
        hinge: "right",
        left: 0,
        front: { entry: fromEntry, face: sideFace("left") },
        back: { entry: currentEntry, face: sideFace("right") },
      };
    }
  }

  const coverDuration =
    transition &&
    (transition.flip === "cover-open" ||
      transition.flip === "back-open" ||
      transition.flip === "cover-close" ||
      transition.flip === "back-close")
      ? transitionDuration(transition, motionMode, durations)
      : durations.open;

  const rootStyle: ViewerStyle = {
    ...viewerCssVariables(),
    "--bv-page-w": `${pageWidth}px`,
    "--bv-page-h": `${pageHeight}px`,
    "--bv-corner-radius": `${profile.cornerRadiusPx}px`,
    "--bv-stack-depth": `${stackDepthPx}px`,
    "--bv-hardcover-stack-depth": `${stackDepthPx}px`,
    "--bv-layflat-stack-depth": `${stackDepthPx}px`,
    "--bv-shift-x": `${shiftPx}px`,
    "--bv-shift-ms": `${shiftDuration(transition, motionMode, durations)}ms`,
    "--bv-flip-ms": `${transitionDuration(transition, motionMode, durations)}ms`,
    "--bv-cover-ms": `${coverDuration}ms`,
    "--bv-ground-opacity": shadow.groundOpacity,
    "--bv-ground-blur": `${shadow.groundBlurPx}px`,
    "--bv-ground-scale-x": shadow.groundScaleX,
    "--bv-contact-opacity": shadow.contactOpacity,
    "--bv-contact-blur": `${shadow.contactBlurPx}px`,
    "--bv-contact-scale-x": shadow.contactScaleX,
    "--bv-book-shadow": `0 ${shadow.bookShadowYOffsetPx}px ${shadow.bookShadowBlurPx}px color-mix(in srgb, var(--bv-shadow) ${Math.round(
      shadow.bookShadowOpacity * 100,
    )}%, transparent)`,
  };

  const contentStyle: CSSProperties = {
    transform: `translate3d(${dragOffset}px, 0px, 0px)`,
    animationDuration:
      transition && (motionMode === "reduced" || transition.flip === "jump")
        ? `${transitionDuration(transition, motionMode, durations)}ms`
        : undefined,
  };

  function pageNode(page: VisiblePage): ReactNode {
    const shadeSide =
      page.face === "left"
        ? styles.pageShadeRight
        : page.face === "right"
          ? styles.pageShadeLeft
          : "";
    return (
      <div
        key={`${page.entry.id}-${page.face}-${retryNonce}`}
        className={styles.pageSlot}
        style={{ left: page.left, width: pageWidth, height: pageHeight }}
        data-page-role={page.role}
      >
        {page.cover ? <span className={styles.boardBacking} aria-hidden /> : null}
        <div className={`${styles.pageFaceWrap} ${page.cover ? styles.coverFace : ""}`}>
          <PageFace
            document={book}
            spread={page.entry.spread}
            face={page.face}
            photoUrl={photoUrl}
            width={pageWidth}
            height={pageHeight}
            pixelRatio={pagePixelRatio}
            data-face-role={page.role}
          />
        </div>
        {page.cover ? <span className={styles.coverSheen} aria-hidden /> : null}
        {page.cover && geometry.binding === "hardcover" ? (
          <span
            className={`${styles.hingeGroove} ${
              page.face === "back" ? styles.hingeGrooveRight : styles.hingeGrooveLeft
            }`}
            aria-hidden
            data-hinge-groove
          />
        ) : null}
        {shadeSide ? <span className={`${styles.pageShade} ${shadeSide}`} aria-hidden /> : null}
        <span
          className={`${styles.pageStack} ${
            page.face === "left" ? styles.pageStackLeft : styles.pageStackRight
          } ${stackClass}`}
          aria-hidden
          data-page-stack
        />
        <span
          className={`${styles.pageStack} ${styles.pageStackBottom} ${stackClass}`}
          aria-hidden
        />
        {profile.coil ? (
          <span className={styles.coilLayer} aria-hidden data-coil-layer>
            {Array.from({
              length: Math.max(4, Math.floor(pageHeight / profile.coilRingSpacingPx)),
            }).map((_, index, all) => (
              <span
                key={index}
                className={styles.coilRing}
                style={{ top: `${(index / Math.max(1, all.length - 1)) * 100}%` }}
              >
                <span className={styles.coilHole} />
              </span>
            ))}
          </span>
        ) : null}
        <span className={styles.pageTurnShade} aria-hidden />
      </div>
    );
  }

  function leafNode(spec: LeafSpec): ReactNode {
    return (
      <div
        key={`leaf-${transition3d?.id ?? 0}`}
        className={`${styles.leaf} ${spec.className} ${
          spec.hinge === "right" ? styles.leafHingeRight : styles.leafHingeLeft
        }`}
        style={{ left: spec.left, width: pageWidth, height: pageHeight }}
        data-leaf={transition?.flip}
        aria-hidden
      >
        <div className={styles.leafFace}>
          <PageFace
            document={book}
            spread={spec.front.entry.spread}
            face={spec.front.face}
            photoUrl={photoUrl}
            width={pageWidth}
            height={pageHeight}
            pixelRatio={pagePixelRatio}
            data-face-role="leaf-front"
          />
          <span className={`${styles.leafShade} ${styles.leafShadeFront}`} />
        </div>
        <div className={`${styles.leafFace} ${styles.leafFaceBack}`}>
          {spec.back ? (
            <>
              <PageFace
                document={book}
                spread={spec.back.entry.spread}
                face={spec.back.face}
                photoUrl={photoUrl}
                width={pageWidth}
                height={pageHeight}
                pixelRatio={pagePixelRatio}
                data-face-role="leaf-back"
              />
              <span className={`${styles.leafShade} ${styles.leafShadeBack}`} />
            </>
          ) : (
            <span className={styles.leafPaperBack} />
          )}
        </div>
      </div>
    );
  }

  const contentAnimationClass =
    transition && (motionMode === "reduced" || transition.flip === "jump")
      ? styles.crossfadeIn
      : "";
  const stateKey = stateDataValue(machine.state);
  const dialogLabel = t("previewOf", { title });

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={dialogLabel}
      className={`${styles.root} ${instant ? styles.instant : ""} ${
        motionMode === "reduced" ? styles.reduced : ""
      }`}
      style={rootStyle}
      data-book-viewer
      data-viewer-state={stateKey}
      data-spread-index={machine.state.kind === "spread" ? machine.state.index : -1}
      data-transition={transition?.flip ?? "none"}
      data-transition-kind={transition?.kind ?? "none"}
      data-transition-id={transition?.id ?? 0}
      data-motion-mode={motionMode}
      data-binding={geometry.binding}
      data-pages-per-spread={geometry.pagesPerSpread}
      data-total-pages={totalPages}
      data-total-states={totalStates}
      data-page-width-px={Math.round(pageWidth * 100) / 100}
      data-page-height-px={Math.round(pageHeight * 100) / 100}
      data-spread-width-px={Math.round(spreadWidth * 100) / 100}
      data-shift-px={Math.round(shiftPx * 100) / 100}
      data-shift-mm={Math.round(shiftMm * 1000) / 1000}
      data-viewer-ready={fitted && fontsReady ? "true" : "false"}
    >
      <style data-book-viewer-fonts>{documentFontFaceCss(book)}</style>
      <header className={styles.header}>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className={styles.button}
          aria-label={t("closePreview")}
        >
          {t("closePreview")}
        </button>
        <div className={styles.titleBlock}>
          <h2 className={styles.title} id="book-viewer-title">
            {title}
          </h2>
          <p className={styles.meta}>
            {bindingLabel(t, geometry.binding)} · {t("previewPagesCount", { count: totalPages })} ·{" "}
            {t("readOnly")}
          </p>
        </div>
        <div className={styles.headerActions}>
          {actions}
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => void toggleFullscreen()}
            aria-label={fullscreen ? t("previewExitFullscreen") : t("previewEnterFullscreen")}
            aria-pressed={fullscreen}
          >
            {fullscreenIcon(fullscreen)}
          </button>
        </div>
      </header>

      <main className={styles.main}>
        <div
          ref={stageRef}
          className={`${styles.stage} ${dragging ? styles.stageDragging : ""} ${
            zoomView.zoom > 1 ? styles.stageZoomed : ""
          }`}
          data-book-viewer-stage
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onDoubleClick={(event) => {
            event.preventDefault();
            if (performance.now() < ignoreDblClickUntilRef.current) return;
            toggleZoomAt(event.clientX, event.clientY);
          }}
        >
          <div ref={stageInnerRef} className={styles.stageInner}>
            <div className={styles.shadowLayer} aria-hidden>
              <span className={styles.groundShadow} style={groundStyle} />
              <span className={styles.contactShadow} style={contactStyle} />
            </div>
            <div className={styles.bookViewport}>
              <div
                className={`${styles.zoomLayer} ${interacting ? "" : styles.zoomLayerSmooth}`}
                style={{
                  transform: `translate3d(${zoomView.pan.x}px, ${zoomView.pan.y}px, 0) scale(${zoomView.zoom})`,
                }}
                data-zoom-layer
                data-zoom={zoomView.zoom}
              >
                {fitted ? (
                  <div
                    className={`${styles.bookRoot} ${bindingClass} ${
                      instant ? styles.bookRootInstant : ""
                    } ${motionMode === "reduced" ? styles.bookRootReduced : ""}`}
                    style={{ width: spreadWidth, height: pageHeight }}
                    data-book-root
                  >
                    <div
                      className={`${styles.bookContent} ${
                        dragging ? styles.bookContentDragging : styles.bookContentSnap
                      } ${instant ? styles.bookContentInstant : ""} ${contentAnimationClass}`}
                      style={contentStyle}
                      data-book-content
                    >
                      {baseIsSpread ? (
                        <span
                          className={`${styles.boardBacking} ${bindingClass}`}
                          style={{
                            left: -profile.boardOverhangPx,
                            top: -profile.boardOverhangPx,
                            width: spreadWidth + profile.boardOverhangPx * 2,
                            height: pageHeight + profile.boardOverhangPx * 2,
                          }}
                          aria-hidden
                        />
                      ) : null}
                      {basePages.map(pageNode)}
                      {leaf ? leafNode(leaf) : null}
                      {baseIsSpread && twoPage && geometry.binding !== "wireo" ? (
                        <span
                          className={`${styles.gutter} ${
                            geometry.binding === "hardcover"
                              ? styles.gutterHardcover
                              : styles.gutterLayflat
                          }`}
                          aria-hidden
                          data-gutter
                        />
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            {!fitted || !fontsReady ? (
              <div
                className={styles.skeletonOverlay}
                role="status"
                aria-label={t("previewLoading")}
                data-book-viewer-skeleton
              >
                <div
                  className={styles.skeletonBook}
                  style={{
                    width: fitted ? spreadWidth : "min(82vw, 640px)",
                    height: fitted ? pageHeight : "min(52vh, 420px)",
                  }}
                >
                  {Array.from({ length: twoPage ? 2 : 1 }).map((_, index) => (
                    <span
                      key={index}
                      className={styles.skeletonPage}
                      style={{ width: `${100 / (twoPage ? 2 : 1)}%`, height: "100%" }}
                    />
                  ))}
                </div>
              </div>
            ) : null}

            {slowVisible && errorUrls.length === 0 ? (
              <div className={styles.slowSpinner} role="status">
                <span className={styles.spinner} aria-hidden />
                <span>{t("previewSlowPage")}</span>
              </div>
            ) : null}

            {errorUrls.length > 0 ? (
              <div className={styles.errorOverlay} role="alert" data-book-viewer-error>
                <p className={styles.errorTitle}>{t("previewImageErrorTitle")}</p>
                <p className={styles.errorBody}>{t("previewImageErrorBody")}</p>
                <button type="button" className={styles.retryButton} onClick={retry}>
                  {t("previewRetry")}
                </button>
              </div>
            ) : null}

            {rotateHint ? (
              <div className={styles.rotateHint} role="status">
                <span>{t("previewRotateHint")}</span>
                <button
                  type="button"
                  className={styles.hintDismiss}
                  onClick={dismissRotateHint}
                  aria-label={t("previewDismissHint")}
                >
                  ×
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className={styles.controlBar}>
          <button
            type="button"
            className={styles.controlButton}
            onClick={goPrevious}
            disabled={stateIndex <= 0}
            aria-label={t("previousSpread")}
          >
            {iconFor("previous")}
          </button>
          <button
            ref={labelButtonRef}
            type="button"
            className={styles.labelButton}
            onClick={() => setJumpOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={jumpOpen}
            aria-label={t("previewChoosePage", { label: currentLabel })}
          >
            <span>{currentLabel}</span>
            <span className={styles.labelChevron} aria-hidden>
              ▾
            </span>
          </button>
          <button
            type="button"
            className={styles.controlButton}
            onClick={goNext}
            disabled={stateIndex >= totalStates - 1}
            aria-label={t("nextSpread")}
          >
            {iconFor("next")}
          </button>
          <button
            type="button"
            className={styles.controlButton}
            onClick={() => applyZoom(resetZoomState())}
            disabled={zoomView.zoom <= BOOK_VIEWER_CONFIG.zoom.min}
            aria-label={t("previewResetZoom")}
          >
            {zoomIcon()}
          </button>
        </div>
      </main>

      <footer className={styles.footer}>
        <span>
          {footer ?? t("previewPosition", { current: stateIndex + 1, total: totalStates })}
        </span>
        <span className={styles.footerHint}>{t("previewKeyboardHint")}</span>
      </footer>

      <p className={styles.liveRegion} aria-live="polite" aria-atomic="true" data-book-viewer-live>
        {liveText}
      </p>

      <nav className={styles.srOnly} aria-label={t("previewPageList")} data-book-viewer-page-list>
        <h2>{t("previewPageList")}</h2>
        <ol>
          {entries.map((entry) => {
            const label = labelForEntry(t, entry, book);
            const summary = summaryForEntry(t, book, entry);
            return (
              <li key={entry.id}>
                <button type="button" tabIndex={-1} onClick={() => goTo(entry.state)}>
                  {label} — {summary}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {jumpOpen ? (
        <div
          className={styles.popoverBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) closeJump();
          }}
        >
          <div
            ref={popoverRef}
            className={styles.popover}
            role="dialog"
            aria-modal="true"
            aria-labelledby="book-viewer-jump-title"
            data-book-viewer-popover
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div className={styles.popoverHeader}>
              <h2 className={styles.popoverTitle} id="book-viewer-jump-title">
                {t("previewJumpTitle")}
              </h2>
              <button
                type="button"
                className={styles.popoverClose}
                onClick={closeJump}
                aria-label={t("close")}
              >
                ×
              </button>
            </div>
            <div className={styles.popoverGrid}>
              {entries.map((entry) => {
                const label = labelForEntry(t, entry, book);
                const summary = summaryForEntry(t, book, entry);
                const photoIds = photoIdsForEntry(book, entry);
                const thumb = photoIds.length > 0 ? photoUrl(photoIds[0]!) : null;
                const current = entry.id === currentEntry.id;
                const aspect =
                  entry.kind === "spread"
                    ? twoPage
                      ? geometry.openAspect
                      : geometry.pageAspect
                    : geometry.pageAspect;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={styles.thumbButton}
                    onClick={() => {
                      goTo(entry.state);
                      closeJump();
                    }}
                    aria-current={current ? "true" : undefined}
                    data-jump-entry={entry.id}
                  >
                    <span className={styles.thumbPreview} style={{ aspectRatio: String(aspect) }}>
                      {thumb ? (
                        // Signed storage URLs are short-lived, so the browser image
                        // element is the right primitive here rather than next/image.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className={styles.thumbImage} src={thumb} alt="" loading="lazy" />
                      ) : (
                        <span className={styles.thumbEmpty} aria-hidden />
                      )}
                    </span>
                    <span className={styles.thumbLabel}>{label}</span>
                    <span className={styles.thumbMeta}>{summary}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>,
    globalThis.document.body,
  );
}
