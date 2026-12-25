"use client";

import { getSize } from "@photobook/projects";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { useCopy } from "@/components/client-copy";
import type { ProjectDetail } from "@/lib/project-client";

import { EditorAdjustPanel } from "./editor-adjust-panel";
import { EditorCanvas } from "./editor-canvas";
import {
  AdjustIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  CopyIcon,
  EyeIcon,
  GridIcon,
  HandIcon,
  HistoryIcon,
  ImagesIcon,
  LayoutIcon,
  LockIcon,
  PaletteIcon,
  PlusIcon,
  RedoIcon,
  SettingsIcon,
  StickerIcon,
  TemplateIcon,
  TextIcon,
  TrashIcon,
  UndoIcon,
  ZoomInIcon,
} from "./editor-icons";
import { EditorInspector } from "./editor-inspector";
import { useEditorPanShortcuts } from "./editor-pan-shortcuts";
import { EditorOverview } from "./editor-overview";
import { EditorPreflight } from "./editor-preflight";
import { EditorPreview } from "./editor-preview";
import { EditorShortcuts, useShortcutHelp } from "./editor-shortcuts";
import { useEditorRuntime } from "./editor-runtime";
import { useEditorStore, type EditorPanel } from "./editor-store";
import { HistoryDialog } from "./editor-top-bar";
import { EditorTour, restartEditorTour } from "./editor-tour";
import {
  BackgroundsPanel,
  ImagesPanel,
  LayoutsPanel,
  StickersPanel,
  TemplatesPanel,
} from "./editor-panels";

type Sheet = EditorPanel | "edit" | "more";

const tabs: Array<{ id: EditorPanel; label: string; icon: typeof ImagesIcon }> = [
  { id: "images", label: "images", icon: ImagesIcon },
  { id: "layouts", label: "layouts", icon: LayoutIcon },
  { id: "adjust", label: "adjust", icon: AdjustIcon },
  { id: "templates", label: "templates", icon: TemplateIcon },
];

function sheetTitle(sheet: Sheet | null, t: (key: string) => string): string {
  if (!sheet) return "";
  if (sheet === "more") return t("moreTools");
  if (sheet === "edit") return t("selectionTools");
  if (sheet === "backgrounds") return t("backgrounds");
  if (sheet === "stickers") return t("stickers");
  return t(sheet);
}

export function EditorMobile({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const runtime = useEditorRuntime();
  const production = runtime.mode === "production";
  const document = useEditorStore((state) => state.document);
  const view = useEditorStore((state) => state.view);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const historyItems = useEditorStore((state) => state.historyItems);
  const saveStatus = useEditorStore((state) => state.saveStatus);
  const setView = useEditorStore((state) => state.setView);
  const setPageMode = useEditorStore((state) => state.setPageMode);
  const setActivePage = useEditorStore((state) => state.setActivePage);
  const pageMode = useEditorStore((state) => state.pageMode);
  const activePage = useEditorStore((state) => state.activePage);
  const jumpToHistory = useEditorStore((state) => state.jumpToHistory);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const duplicateSelected = useEditorStore((state) => state.duplicateSelected);
  const removeSelected = useEditorStore((state) => state.removeSelected);
  const toggleLockSelected = useEditorStore((state) => state.toggleLockSelected);
  const clearSelection = useEditorStore((state) => state.clearSelection);
  const addSpread = useEditorStore((state) => state.addSpread);
  const addText = useEditorStore((state) => state.addText);
  const duplicateSpread = useEditorStore((state) => state.duplicateSpread);
  const removeSpread = useEditorStore((state) => state.removeSpread);
  const panTool = useEditorStore((state) => state.panTool);
  const togglePanTool = useEditorStore((state) => state.togglePanTool);
  const fitToScreen = useEditorStore((state) => state.fitToScreen);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const preflightOpen = useEditorStore((state) => state.preflightOpen);
  const setPreflightOpen = useEditorStore((state) => state.setPreflightOpen);
  const setSizeDialogOpen = useEditorStore((state) => state.setSizeDialogOpen);
  const [shortcutsOpen, setShortcutsOpen] = useShortcutHelp();
  useEditorPanShortcuts();
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const overviewButtonRef = useRef<HTMLButtonElement>(null);
  const photoUrls = useMemo(
    () =>
      new Map(
        project.photos.map((photo) => [photo.id, photo.thumbUrl ?? photo.previewUrl ?? null]),
      ),
    [project.photos],
  );

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setViewportHeight(viewport.height);
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);

  useEffect(() => {
    function onOrientation() {
      window.dispatchEvent(new Event("resize"));
    }
    window.addEventListener("orientationchange", onOrientation);
    return () => window.removeEventListener("orientationchange", onOrientation);
  }, []);

  useEffect(() => {
    if (!sheet) return;
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setSheet(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet]);

  const entries = useMemo(
    () => (document ? [document.cover, ...document.spreads] : []),
    [document],
  );
  const currentIndex = view.kind === "cover" ? 0 : Math.min(entries.length - 1, view.index + 1);

  if (!document) return null;

  const selectedElement = (() => {
    if (selectedIds.length !== 1) return null;
    const id = selectedIds[0];
    return (
      [document.cover, ...document.spreads]
        .flatMap((spread) => spread.elements)
        .find((element) => element.id === id) ?? null
    );
  })();

  function openSheet(next: Sheet) {
    setSheet((current) => (current === next ? null : next));
  }

  function goTo(index: number) {
    const target = entries[index];
    if (!target) return;
    setPageMode(false);
    setActivePage(0);
    if (target.kind === "cover") setView({ kind: "cover" });
    else setView({ kind: "interior", index: index - 1 });
  }

  function showCoverZone(index: number) {
    setView({ kind: "cover" });
    setPageMode(true);
    setActivePage(index);
  }

  return (
    <div
      data-editor
      className="fixed inset-0 z-[100] flex flex-col bg-surface-warm text-ink-950"
      style={{ height: viewportHeight ? `${viewportHeight}px` : "100dvh" }}
    >
      <header
        className="flex shrink-0 items-center gap-1 border-b border-line bg-surface-raised px-1"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <Link
          href={runtime.backHref ?? `/projects/${project.id}`}
          className="inline-flex h-11 w-11 items-center justify-center rounded-md text-ink-700 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          aria-label={production ? "Back to order" : t("backToProject")}
        >
          <ArrowLeftIcon className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink-950">{project.title}</p>
          <p className="truncate text-[10px] text-ink-500">
            {saveStatus === "saved"
              ? t("saved")
              : saveStatus === "saving"
                ? t("saving")
                : saveStatus === "offline"
                  ? t("savedOffline")
                  : t("unsaved")}
          </p>
        </div>
        {!production ? (
          <button
            type="button"
            onClick={() => setSizeDialogOpen(true)}
            disabled={project.status !== "draft" || project.staffLocked}
            aria-label={`Change book size, ${
              document
                ? (document.product.sizeLabel ?? getSize(document.product.size).label)
                : "Size"
            }`}
            title="Change book size"
            className="inline-flex h-9 max-w-20 shrink-0 items-center rounded-full border border-line bg-surface-muted px-2 text-[10px] font-semibold text-ink-800 disabled:opacity-60"
          >
            <span className="truncate">
              {document
                ? (document.product.sizeLabel ?? getSize(document.product.size).label)
                : "Size"}
            </span>
          </button>
        ) : null}
        <button
          type="button"
          onClick={undo}
          className="inline-flex h-11 w-11 items-center justify-center rounded-md text-ink-700 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          aria-label={t("undo")}
        >
          <UndoIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={redo}
          className="inline-flex h-11 w-11 items-center justify-center rounded-md text-ink-700 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          aria-label={t("redo")}
        >
          <RedoIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="inline-flex h-11 w-11 items-center justify-center rounded-md text-ink-700 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          aria-label={t("historyTitle")}
        >
          <HistoryIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => setPreviewOpen(true)}
          className="inline-flex h-11 w-11 items-center justify-center rounded-md text-ink-700 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          aria-label={t("preview")}
        >
          <EyeIcon className="h-5 w-5" />
        </button>
      </header>

      <main className="relative min-h-0 flex-1 overflow-hidden bg-[radial-gradient(circle_at_50%_0%,#fffaf4_0%,#f4ede3_45%,#e9ddce_100%)]">
        <EditorCanvas project={project} />
      </main>

      {selectedElement ? (
        <div
          role="toolbar"
          aria-label={t("selectionTools")}
          className="absolute inset-x-0 z-30 flex justify-center px-2"
          style={{ bottom: "calc(112px + env(safe-area-inset-bottom))" }}
        >
          <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-line bg-surface-raised/95 p-1 shadow-lift backdrop-blur">
            <button
              type="button"
              onClick={() => openSheet("edit")}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 text-[11px] font-semibold text-ink-800 hover:bg-surface-muted"
            >
              {t("edit")}
            </button>
            <button
              type="button"
              onClick={duplicateSelected}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-700 hover:bg-surface-muted"
              aria-label={t("duplicate")}
            >
              <CopyIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={toggleLockSelected}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-700 hover:bg-surface-muted"
              aria-label={t("lock")}
            >
              <LockIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={removeSelected}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-danger hover:bg-red-50"
              aria-label={t("delete")}
            >
              <TrashIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="inline-flex h-11 min-w-11 items-center justify-center rounded-full px-3 text-[11px] font-semibold text-ink-700 hover:bg-surface-muted"
            >
              {t("done")}
            </button>
          </div>
        </div>
      ) : null}

      <div
        className="shrink-0 border-t border-line bg-surface-raised"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {view.kind === "cover" ? (
          <div
            className="flex gap-1 border-b border-line px-2 py-1.5"
            role="tablist"
            aria-label={t("pageStripCover")}
          >
            {(
              [
                [0, t("backCover")],
                ...(document.product.binding === "wireo" ? [] : [[1, t("spineLabel")] as const]),
                [2, t("frontCover")],
              ] as const
            ).map(([index, label]) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={pageMode && activePage === index}
                onClick={() => showCoverZone(index)}
                className={`min-h-10 flex-1 rounded-md border px-2 text-[11px] font-semibold ${
                  pageMode && activePage === index
                    ? "border-brand-700 bg-brand-50 text-brand-900"
                    : "border-line bg-surface-raised text-ink-600"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex gap-1.5 overflow-x-auto px-2 py-1.5">
          <div className="flex gap-1.5" role="tablist" aria-label={t("spreads")}>
            {entries.map((spread, index) => {
              const label =
                spread.kind === "cover"
                  ? t("mobileCover")
                  : t("mobileSpread", {
                      from: index * 2 - 1,
                      to: index * 2,
                    });
              return (
                <button
                  key={spread.id}
                  type="button"
                  role="tab"
                  aria-selected={currentIndex === index}
                  onClick={() => goTo(index)}
                  className={`inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 text-[11px] font-semibold ${
                    currentIndex === index
                      ? "border-brand-700 bg-brand-50 text-brand-900"
                      : "border-line bg-surface-raised text-ink-600"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => addSpread()}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-dashed border-line text-ink-600"
            aria-label={t("addPage")}
          >
            <PlusIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={togglePanTool}
            aria-pressed={panTool}
            aria-label={t("panToolHint")}
            title={t("panToolHint")}
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border ${
              panTool
                ? "border-brand-700 bg-brand-700 text-white"
                : "border-line bg-surface-raised text-ink-700"
            }`}
          >
            <HandIcon className="h-5 w-5" />
          </button>
        </div>

        <div
          className="grid grid-cols-5 border-t border-line"
          role="tablist"
          aria-label={t("tabsLabel")}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={sheet === tab.id}
              onClick={() => openSheet(tab.id)}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                sheet === tab.id ? "text-brand-800" : "text-ink-600"
              }`}
            >
              <tab.icon className="h-5 w-5" />
              {t(tab.label)}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={sheet === "more"}
            onClick={() => openSheet("more")}
            className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
              sheet === "more" ? "text-brand-800" : "text-ink-600"
            }`}
          >
            <PaletteIcon className="h-5 w-5" />
            {t("moreTools")}
          </button>
        </div>
      </div>

      {sheet ? (
        <div className="fixed inset-0 z-[120]">
          <button
            type="button"
            className="absolute inset-0 bg-ink-950/40"
            aria-label={t("close")}
            onClick={() => setSheet(null)}
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label={sheetTitle(sheet, t)}
            className="absolute inset-x-0 bottom-0 flex max-h-[80dvh] flex-col overflow-hidden rounded-t-2xl border border-line bg-surface-raised shadow-lift"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            <header className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="mx-auto h-1 w-10 rounded-full bg-line" aria-hidden />
              <h2 className="sr-only">{sheetTitle(sheet, t)}</h2>
              <button
                ref={closeRef}
                type="button"
                onClick={() => setSheet(null)}
                className="absolute right-2 inline-flex h-11 min-w-11 items-center justify-center rounded-md px-3 text-xs font-semibold text-ink-700"
              >
                {t("close")}
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {sheet === "images" ? <ImagesPanel project={project} /> : null}
              {sheet === "layouts" ? <LayoutsPanel project={project} /> : null}
              {sheet === "adjust" ? <EditorAdjustPanel project={project} /> : null}
              {sheet === "templates" ? <TemplatesPanel /> : null}
              {sheet === "backgrounds" ? <BackgroundsPanel /> : null}
              {sheet === "stickers" ? <StickersPanel /> : null}
              {sheet === "edit" ? (
                <div className="p-3">
                  {selectedIds.length === 1 ? (
                    <EditorInspector inline />
                  ) : (
                    <p className="text-sm text-ink-600">{t("selectOne")}</p>
                  )}
                </div>
              ) : null}
              {sheet === "more" ? (
                <div className="space-y-2 p-3">
                  <button
                    type="button"
                    onClick={() => {
                      addText();
                      setSheet(null);
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                  >
                    <TextIcon className="h-4 w-4" /> {t("addText")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addSpread();
                      setSheet(null);
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                  >
                    <PlusIcon className="h-4 w-4" /> {t("addPage")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      fitToScreen();
                      setSheet(null);
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                  >
                    <ZoomInIcon className="h-4 w-4" /> {t("zoomFit")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      duplicateSpread();
                      setSheet(null);
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                  >
                    <CopyIcon className="h-4 w-4" /> {t("duplicateSpread")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      removeSpread();
                      setSheet(null);
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-danger"
                  >
                    <TrashIcon className="h-4 w-4" /> {t("deleteSpread")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheet("backgrounds")}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                  >
                    <PaletteIcon className="h-4 w-4" /> {t("backgrounds")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheet("stickers")}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                  >
                    <StickerIcon className="h-4 w-4" /> {t("stickers")}
                  </button>
                  {!production ? (
                    <button
                      type="button"
                      disabled={project.status !== "draft" || project.staffLocked}
                      onClick={() => {
                        setSheet(null);
                        setSizeDialogOpen(true);
                      }}
                      className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800 disabled:opacity-60"
                    >
                      <SettingsIcon className="h-4 w-4" /> Book size:{" "}
                      {document
                        ? (document.product.sizeLabel ?? getSize(document.product.size).label)
                        : "—"}
                    </button>
                  ) : null}
                  <button
                    ref={overviewButtonRef}
                    type="button"
                    onClick={() => {
                      setSheet(null);
                      setOverviewOpen(true);
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                  >
                    <GridIcon className="h-4 w-4" /> {t("overview")}
                  </button>
                  {production && runtime.onOpenCustomerVersion ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSheet(null);
                        runtime.onOpenCustomerVersion?.();
                      }}
                      className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                    >
                      <EyeIcon className="h-4 w-4" /> Customer&apos;s final version
                    </button>
                  ) : null}
                  {production && runtime.onOpenRevisions ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSheet(null);
                        runtime.onOpenRevisions?.();
                      }}
                      className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                    >
                      <HistoryIcon className="h-4 w-4" /> Revisions &amp; reset
                    </button>
                  ) : null}
                  {!production ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSheet(null);
                        setPreflightOpen(true);
                      }}
                      className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                    >
                      <CheckCircleIcon className="h-4 w-4" /> {t("preflight")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setSheet(null);
                      setShortcutsOpen(true);
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                  >
                    ? {t("shortcuts")}
                  </button>
                  {!production ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSheet(null);
                        restartEditorTour();
                      }}
                      className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-sm font-medium text-ink-800"
                    >
                      {t("tourWelcomeTitle")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}

      <HistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        items={historyItems}
        onJump={jumpToHistory}
      />
      <EditorPreview project={project} open={previewOpen} onOpenChange={setPreviewOpen} />
      <EditorOverview
        open={overviewOpen}
        photoUrls={photoUrls}
        onClose={() => {
          setOverviewOpen(false);
          requestAnimationFrame(() => overviewButtonRef.current?.focus());
        }}
      />
      {!production ? (
        <EditorPreflight project={project} open={preflightOpen} onOpenChange={setPreflightOpen} />
      ) : null}
      <EditorShortcuts open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <EditorTour enabled={!production} />
    </div>
  );
}
