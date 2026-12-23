"use client";

import {
  preflight,
  summarisePreflight,
  type PhotoBookDocument,
  type PreflightIssue,
  type Spread,
} from "@photobook/document";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useCopy } from "@/components/client-copy";

import { FitSpread } from "@/components/book-viewer/spread-view";
import {
  CheckCircleIcon,
  ChevronLeftIcon,
  CopyIcon,
  GridIcon,
  HandIcon,
  PlusIcon,
  TrashIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./editor-icons";
import { pageNumberRange } from "./editor-page-target";
import { useEditorStore } from "./editor-store";

interface OverviewEntry {
  key: string;
  kind: "cover" | "interior";
  spread: Spread;
  spreadIndex: number | null;
  title: string;
  pageLabel: string;
}

function useOverviewEntries(
  document: PhotoBookDocument | null,
  t: (key: string, values?: Record<string, string | number>) => string,
) {
  return useMemo<OverviewEntry[]>(() => {
    if (!document) return [];
    const cover: OverviewEntry = {
      key: "cover",
      kind: "cover",
      spread: document.cover,
      spreadIndex: null,
      title: t("coverLabel"),
      pageLabel: t("coverLabel"),
    };
    return [
      cover,
      ...document.spreads.map((spread, index) => {
        const range = pageNumberRange(document, index);
        return {
          key: spread.id,
          kind: "interior" as const,
          spread,
          spreadIndex: index,
          title: `${t("spreadLabel")} ${index + 1}`,
          pageLabel:
            range.from === range.to
              ? `${t("page")} ${range.from}`
              : `${t("pagesRange", { from: String(range.from), to: String(range.to) })}`,
        };
      }),
    ];
  }, [document, t]);
}

function issuesForSpread(issues: PreflightIssue[], spread: Spread): PreflightIssue[] {
  return issues.filter((issue) => issue.spreadId === spread.id);
}

function PreflightBadge({
  issues,
  t,
}: {
  issues: PreflightIssue[];
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  const summary = summarisePreflight(issues);
  if (summary.critical > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2 py-0.5 text-[10px] font-semibold text-danger">
        <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden />
        {t("overviewCritical", { count: summary.critical })}
      </span>
    );
  }
  if (summary.warning > 0) {
    return (
      <span className="bg-amber-100 text-amber-800 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold">
        <span className="bg-amber-500 h-1.5 w-1.5 rounded-full" aria-hidden />
        {t("overviewWarning", { count: summary.warning })}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
      <CheckCircleIcon className="h-3 w-3" aria-hidden />
      {t("overviewClear")}
    </span>
  );
}

export function EditorOverview({
  open,
  onClose,
  photoUrls,
}: {
  open: boolean;
  onClose: () => void;
  photoUrls: Map<string, string | null>;
}) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const view = useEditorStore((state) => state.view);
  const setView = useEditorStore((state) => state.setView);
  const panTool = useEditorStore((state) => state.panTool);
  const togglePanTool = useEditorStore((state) => state.togglePanTool);
  const addSpread = useEditorStore((state) => state.addSpread);
  const duplicateSpread = useEditorStore((state) => state.duplicateSpread);
  const removeSpread = useEditorStore((state) => state.removeSpread);
  const moveSpread = useEditorStore((state) => state.moveSpread);
  const entries = useOverviewEntries(document, t);
  const [mounted, setMounted] = useState(false);
  const [selected, setSelected] = useState(0);
  const [spacing, setSpacing] = useState(1);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const savedScroll = useRef({ top: 0, left: 0 });
  const dragRef = useRef<{ from: number; suppressed: boolean } | null>(null);
  const panRef = useRef<{ y: number; top: number } | null>(null);
  const touchRef = useRef<{ y: number; top: number } | null>(null);

  const issues = useMemo(() => {
    if (!document) return [] as PreflightIssue[];
    try {
      return preflight(document);
    } catch {
      return [] as PreflightIssue[];
    }
  }, [document]);

  useEffect(() => {
    // Portals need a client document; this only runs once after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const host = scrollRef.current;
    if (!host) return;
    const observer = new ResizeObserver(() => {
      setViewport({ width: host.clientWidth, height: host.clientHeight });
    });
    observer.observe(host);
    setViewport({ width: host.clientWidth, height: host.clientHeight });
    return () => observer.disconnect();
  }, [mounted, open]);

  const phone = viewport.width > 0 && viewport.width < 640;
  const padding = 16;
  const spacingSteps = phone
    ? [
        { gap: 8, minWidth: 160 },
        { gap: 12, minWidth: 220 },
        { gap: 16, minWidth: 280 },
      ]
    : [
        { gap: 8, minWidth: 180 },
        { gap: 12, minWidth: 230 },
        { gap: 18, minWidth: 300 },
      ];
  const step = spacingSteps[spacing] ?? spacingSteps[1]!;
  const gap = step.gap;
  const maxColumns = phone ? 2 : 6;
  const availableWidth = Math.max(0, viewport.width - padding * 2);
  const columns =
    availableWidth > 0
      ? Math.max(
          1,
          Math.min(maxColumns, Math.floor((availableWidth + gap) / (step.minWidth + gap))),
        )
      : 1;
  // The workspace is locked to the viewport width. Only spacing and the
  // resulting card size change, so browsing never introduces sideways scroll.
  const contentWidth = viewport.width;
  const cardWidth = availableWidth > 0 ? (availableWidth - gap * (columns - 1)) / columns : 0;
  const cardHeight = cardWidth > 0 ? cardWidth / 1.55 + 48 : 0;
  const rowHeight = cardHeight + gap;
  const rows = Math.max(1, Math.ceil(entries.length / columns));
  const totalHeight = rows * rowHeight + padding * 2;
  const spacingLabel =
    spacing === 0
      ? t("overviewSpacingCompact")
      : spacing === 2
        ? t("overviewSpacingSpacious")
        : t("overviewSpacingComfortable");

  useEffect(() => {
    if (!open || !document) return;
    const active =
      view.kind === "cover"
        ? 0
        : Math.max(
            0,
            entries.findIndex((entry) => entry.spreadIndex === view.index),
          );
    // Clamp a persisted selection when pages are removed or reordered.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelected((current) => (current < entries.length ? current : active));
  }, [document, entries, open, view]);

  useEffect(() => {
    if (!open) return;
    const host = scrollRef.current;
    if (!host) return;
    const frame = requestAnimationFrame(() => {
      host.scrollTop = savedScroll.current.top;
      host.scrollLeft = 0;
      setScroll({ top: host.scrollTop, left: 0 });
      host.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open || !viewport.height || !rowHeight) return;
    const host = scrollRef.current;
    if (!host) return;
    const top = padding + Math.floor(selected / columns) * rowHeight;
    const bottom = top + cardHeight;
    const scrollTo = (next: number) => {
      if (typeof host.scrollTo === "function") {
        host.scrollTo({ top: next, behavior: "smooth" });
      } else {
        host.scrollTop = next;
      }
    };
    if (top < host.scrollTop + padding) {
      scrollTo(Math.max(0, top - padding));
    } else if (bottom > host.scrollTop + host.clientHeight - padding) {
      scrollTo(bottom - host.clientHeight + padding);
    }
  }, [cardHeight, columns, open, padding, rowHeight, selected, viewport.height]);

  const photoUrl = useCallback((id: string) => photoUrls.get(id) ?? null, [photoUrls]);

  const openEntry = useCallback(
    (entry: OverviewEntry | undefined) => {
      if (!entry) return;
      if (entry.kind === "cover") setView({ kind: "cover" });
      else setView({ kind: "interior", index: entry.spreadIndex ?? 0 });
      onClose();
    },
    [onClose, setView],
  );

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      openEntry(entries[selected]);
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 1 : -1;
      setSelected((current) => Math.max(0, Math.min(entries.length - 1, current + delta)));
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? columns : -columns;
      setSelected((current) => Math.max(0, Math.min(entries.length - 1, current + delta)));
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setSelected(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setSelected(Math.max(0, entries.length - 1));
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      setSpacing((current) => Math.min(2, current + 1));
      return;
    }
    if (event.key === "-") {
      event.preventDefault();
      setSpacing((current) => Math.max(0, current - 1));
      return;
    }
    if (event.code === "Space") {
      event.preventDefault();
      setSpaceDown(true);
    }
  }

  function startPan(event: React.PointerEvent<HTMLDivElement>) {
    if (!(panTool || spaceDown || event.button === 1)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    panRef.current = {
      y: event.clientY,
      top: event.currentTarget.scrollTop,
    };
  }

  function movePan(event: React.PointerEvent<HTMLDivElement>) {
    const pan = panRef.current;
    const host = scrollRef.current;
    if (!pan || !host) return;
    host.scrollTop = pan.top - (event.clientY - pan.y);
  }

  function endPan() {
    panRef.current = null;
  }

  function onTouchStart(event: React.TouchEvent<HTMLDivElement>) {
    if (event.touches.length !== 2) return;
    const [first, second] = [event.touches[0], event.touches[1]];
    if (!first || !second) return;
    touchRef.current = {
      y: (first.clientY + second.clientY) / 2,
      top: event.currentTarget.scrollTop,
    };
  }

  function onTouchMove(event: React.TouchEvent<HTMLDivElement>) {
    const touch = touchRef.current;
    if (!touch || event.touches.length !== 2) return;
    const [first, second] = [event.touches[0], event.touches[1]];
    if (!first || !second) return;
    event.preventDefault();
    const y = (first.clientY + second.clientY) / 2;
    event.currentTarget.scrollTop = touch.top - (y - touch.y);
  }

  function onTouchEnd(event: React.TouchEvent<HTMLDivElement>) {
    if (event.touches.length < 2) touchRef.current = null;
  }

  function addAfter(entry: OverviewEntry) {
    if (!entry) return;
    if (entry.kind === "cover") setView({ kind: "cover" });
    else setView({ kind: "interior", index: entry.spreadIndex ?? 0 });
    addSpread();
    const state = useEditorStore.getState();
    if (state.view.kind === "interior") setSelected(state.view.index + 1);
    setMenuFor(null);
  }

  function duplicateEntry(entry: OverviewEntry) {
    if (!entry || entry.kind !== "interior") return;
    setView({ kind: "interior", index: entry.spreadIndex ?? 0 });
    duplicateSpread();
    const state = useEditorStore.getState();
    if (state.view.kind === "interior") setSelected(state.view.index + 1);
    setMenuFor(null);
  }

  function removeEntry(entry: OverviewEntry) {
    if (!entry || entry.kind !== "interior") return;
    setView({ kind: "interior", index: entry.spreadIndex ?? 0 });
    removeSpread();
    setSelected((current) => Math.max(0, Math.min(current, entries.length - 2)));
    setMenuFor(null);
  }

  function startDrag(event: React.DragEvent<HTMLElement>, index: number) {
    dragRef.current = { from: index, suppressed: false };
    setDraggingIndex(index);
    event.dataTransfer.setData("text/plain", String(index));
    event.dataTransfer.effectAllowed = "move";
    setMenuFor(null);
  }

  function overDrag(event: React.DragEvent<HTMLElement>, index: number) {
    if (!dragRef.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropIndex(index);
  }

  function dropOn(event: React.DragEvent<HTMLElement>, index: number) {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    const target = entries[index];
    const source = entries[drag.from];
    if (target?.kind === "interior" && source?.kind === "interior") {
      setView({ kind: "interior", index: source.spreadIndex ?? 0 });
      moveSpread(target.spreadIndex ?? 0);
      setSelected(index + 1);
    }
    dragRef.current = { ...drag, suppressed: true };
    setDropIndex(null);
    setDraggingIndex(null);
    window.setTimeout(() => {
      dragRef.current = null;
    }, 0);
  }

  function endDrag() {
    setDropIndex(null);
    setDraggingIndex(null);
    window.setTimeout(() => {
      dragRef.current = null;
    }, 0);
  }

  if (!mounted || !open || !document) return null;

  const startRow = Math.max(0, Math.floor((scroll.top - padding) / Math.max(1, rowHeight)) - 1);
  const endRow = Math.min(
    rows - 1,
    Math.ceil((scroll.top + viewport.height - padding) / Math.max(1, rowHeight)) + 1,
  );
  const visibleRows = Array.from(
    { length: Math.max(0, endRow - startRow + 1) },
    (_, offset) => startRow + offset,
  );
  const selectedRow = Math.floor(selected / columns);
  const selectedVisible = Boolean(entries[selected]) && visibleRows.includes(selectedRow);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("overviewTitle")}
      className="fixed inset-0 z-[140] flex flex-col bg-ink-950 text-cream"
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2 sm:px-5">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-xs font-semibold text-cream hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream"
          aria-label={t("closeOverview")}
        >
          <ChevronLeftIcon className="h-4 w-4" aria-hidden />
          {t("closeOverview")}
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <GridIcon className="h-4 w-4 text-cream/70" aria-hidden />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{t("overviewTitle")}</h2>
            <p className="truncate text-[11px] text-cream/60">{t("overviewBody")}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSpacing((current) => Math.max(0, current - 1))}
            disabled={spacing === 0}
            className="rounded-full border border-white/20 p-2 text-cream hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream disabled:opacity-30"
            aria-label={t("overviewLessSpacing")}
            title={t("overviewLessSpacing")}
          >
            <ZoomOutIcon className="h-4 w-4" aria-hidden />
          </button>
          <span aria-live="polite" className="min-w-20 text-center text-[11px] text-cream/70">
            {spacingLabel}
          </span>
          <button
            type="button"
            onClick={() => setSpacing((current) => Math.min(2, current + 1))}
            disabled={spacing === 2}
            className="rounded-full border border-white/20 p-2 text-cream hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream disabled:opacity-30"
            aria-label={t("overviewMoreSpacing")}
            title={t("overviewMoreSpacing")}
          >
            <ZoomInIcon className="h-4 w-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={togglePanTool}
            aria-pressed={panTool}
            aria-label={t("panToolHint")}
            title={t("panToolHint")}
            className={`rounded-full border p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream ${
              panTool
                ? "border-brand-300 bg-brand-600 text-white"
                : "border-white/20 text-cream hover:bg-white/10"
            }`}
          >
            <HandIcon className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </header>

      <div
        ref={scrollRef}
        role="grid"
        aria-label={t("overviewGrid")}
        aria-activedescendant={
          selectedVisible && entries[selected]
            ? `overview-card-${entries[selected].key}`
            : undefined
        }
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onKeyUp={(event) => {
          if (event.code === "Space") setSpaceDown(false);
        }}
        onBlur={() => setSpaceDown(false)}
        onScroll={(event) => {
          const next = {
            top: event.currentTarget.scrollTop,
            left: event.currentTarget.scrollLeft,
          };
          savedScroll.current = next;
          setScroll(next);
        }}
        onPointerDown={startPan}
        onPointerMove={movePan}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        className={`relative flex-1 overflow-y-auto overflow-x-hidden outline-none [scrollbar-color:rgba(255,250,244,0.4)_transparent] [scrollbar-width:thin] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cream/60 ${
          panTool || spaceDown ? "cursor-grab active:cursor-grabbing" : ""
        }`}
      >
        <div
          style={{
            position: "relative",
            width: contentWidth || "100%",
            height: totalHeight || "100%",
          }}
        >
          {visibleRows.map((row) => {
            const start = row * columns;
            const rowEntries = entries.slice(start, start + columns);
            return (
              <div
                key={row}
                role="row"
                style={{
                  position: "absolute",
                  top: padding + row * rowHeight,
                  left: padding,
                  width: Math.max(0, contentWidth - padding * 2),
                  display: "grid",
                  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  gap,
                }}
              >
                {rowEntries.map((entry, offset) => {
                  const index = start + offset;
                  const spreadIssues = issuesForSpread(issues, entry.spread);
                  const isSelected = selected === index;
                  const dragging = draggingIndex === index;
                  return (
                    <div
                      key={entry.key}
                      id={`overview-card-${entry.key}`}
                      role="gridcell"
                      aria-selected={isSelected}
                      tabIndex={-1}
                      draggable={!panTool && entry.kind === "interior"}
                      onDragStart={(event) => {
                        if (panTool || entry.kind !== "interior") {
                          event.preventDefault();
                          return;
                        }
                        startDrag(event, index);
                      }}
                      onDragOver={(event) => overDrag(event, index)}
                      onDrop={(event) => dropOn(event, index)}
                      onDragEnd={endDrag}
                      onClick={() => {
                        if (panTool || dragRef.current?.suppressed) return;
                        setSelected(index);
                        openEntry(entry);
                      }}
                      onDoubleClick={() => {
                        if (!panTool) openEntry(entry);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelected(index);
                          openEntry(entry);
                        }
                      }}
                      className={`relative flex min-w-0 flex-col rounded-xl border bg-white/5 p-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream ${
                        isSelected
                          ? "border-cream/80 bg-white/10"
                          : "border-white/15 hover:border-cream/50"
                      } ${dragging ? "opacity-50" : ""}`}
                      style={{ height: cardHeight }}
                    >
                      <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-cream/95">
                        <FitSpread
                          document={document}
                          spread={entry.spread}
                          photoUrl={photoUrl}
                          showGutter={
                            entry.kind === "interior" && document.product.binding !== "layflat"
                          }
                          label={entry.title}
                        />
                      </div>
                      <div className="mt-1.5 flex min-w-0 items-center gap-1.5 px-1 pb-0.5">
                        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-cream">
                          {entry.pageLabel}
                        </span>
                        <PreflightBadge issues={spreadIssues} t={t} />
                        <button
                          type="button"
                          aria-label={t("overviewCardMenu", { title: entry.title })}
                          aria-expanded={menuFor === entry.key}
                          onClick={(event) => {
                            event.stopPropagation();
                            setMenuFor((current) => (current === entry.key ? null : entry.key));
                          }}
                          className="rounded-md px-1.5 py-0.5 text-sm leading-none text-cream/70 hover:bg-white/10 hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream"
                        >
                          ⋯
                        </button>
                      </div>
                      {menuFor === entry.key ? (
                        <div
                          role="menu"
                          className="absolute bottom-11 right-2 z-20 w-44 overflow-hidden rounded-lg border border-white/15 bg-ink-950/95 py-1 shadow-lift backdrop-blur"
                        >
                          <button
                            type="button"
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-cream hover:bg-white/10"
                            onClick={(event) => {
                              event.stopPropagation();
                              addAfter(entry);
                            }}
                          >
                            <PlusIcon className="h-3.5 w-3.5" aria-hidden />
                            {t("overviewAddSpread")}
                          </button>
                          {entry.kind === "interior" ? (
                            <>
                              <button
                                type="button"
                                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-cream hover:bg-white/10"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  duplicateEntry(entry);
                                }}
                              >
                                <CopyIcon className="h-3.5 w-3.5" aria-hidden />
                                {t("overviewDuplicateSpread")}
                              </button>
                              <button
                                type="button"
                                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-danger hover:bg-white/10"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  removeEntry(entry);
                                }}
                                disabled={document.spreads.length <= 1}
                              >
                                <TrashIcon className="h-3.5 w-3.5" aria-hidden />
                                {t("overviewRemoveSpread")}
                              </button>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                      {dropIndex === index && entry.kind === "interior" ? (
                        <span
                          className="pointer-events-none absolute inset-y-1 -left-1.5 w-1 rounded-full bg-cream"
                          aria-hidden
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-3 py-2 text-[11px] text-cream/60 sm:px-5">
        <span>{t("overviewKeyboardHint")}</span>
        <span>{t("overviewPanHint")}</span>
      </footer>
    </div>,
    globalThis.document.body,
  );
}
