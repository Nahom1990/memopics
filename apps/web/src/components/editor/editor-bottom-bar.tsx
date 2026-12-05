"use client";

import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from "@photobook/ui";
import { useState } from "react";

import { useCopy } from "@/components/client-copy";
import type { ProjectDetail } from "@/lib/project-client";
import type { Spread } from "@photobook/document";

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  GridIcon,
  PageIcon,
  PlusIcon,
  SpreadIcon,
  TrashIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./editor-icons";
import { useEditorStore } from "./editor-store";

function spreadPhotos(spread: Spread): string[] {
  return spread.elements
    .filter((element) => element.type === "photo-frame" && element.photoId)
    .map((element) => (element.type === "photo-frame" ? element.photoId : null))
    .filter((value): value is string => Boolean(value));
}

function SpreadThumb({
  spread,
  photoUrls,
  className = "",
}: {
  spread: Spread;
  photoUrls: Map<string, string | null>;
  className?: string;
}) {
  const photos = [...new Set(spreadPhotos(spread))].slice(0, 2);
  const pages = Math.min(3, Math.max(1, spread.pages.length));
  return (
    <span
      className={`relative flex overflow-hidden rounded-[3px] border border-ink-950/10 bg-cream ${className}`}
      style={{ aspectRatio: pages === 3 ? "2.2 / 1" : `${pages * 0.75} / 1` }}
      aria-hidden
    >
      {Array.from({ length: pages }).map((_, index) => {
        const photoId = photos[index] ?? photos[0];
        const url = photoId ? photoUrls.get(photoId) : null;
        return (
          <span
            key={index}
            className="relative min-w-0 flex-1 border-r border-ink-950/10 bg-paper last:border-r-0"
          >
            {url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
            ) : null}
          </span>
        );
      })}
      {spread.kind === "cover" ? (
        <span className="absolute inset-y-0 left-1/2 w-px bg-brand-700/70" />
      ) : null}
    </span>
  );
}

export function EditorBottomBar({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const view = useEditorStore((state) => state.view);
  const pageMode = useEditorStore((state) => state.pageMode);
  const zoom = useEditorStore((state) => state.zoom);
  const guidesVisible = useEditorStore((state) => state.guidesVisible);
  const setView = useEditorStore((state) => state.setView);
  const setPageMode = useEditorStore((state) => state.setPageMode);
  const setZoom = useEditorStore((state) => state.setZoom);
  const toggleGuides = useEditorStore((state) => state.toggleGuides);
  const goNext = useEditorStore((state) => state.goNext);
  const goPrevious = useEditorStore((state) => state.goPrevious);
  const addSpread = useEditorStore((state) => state.addSpread);
  const duplicateSpread = useEditorStore((state) => state.duplicateSpread);
  const removeSpread = useEditorStore((state) => state.removeSpread);
  const moveSpread = useEditorStore((state) => state.moveSpread);
  const [overviewOpen, setOverviewOpen] = useState(false);

  const photoUrls = new Map(
    project.photos.map((photo) => [photo.id, photo.thumbUrl ?? photo.previewUrl]),
  );

  if (!document) return null;

  const activeSpread = view.kind === "interior" ? document.spreads[view.index] : null;

  return (
    <footer className="relative z-20 min-w-0 overflow-hidden border-t border-line bg-surface-raised/95 shadow-[0_-4px_18px_rgba(54,20,11,0.05)] backdrop-blur">
      <div className="flex min-h-20 items-stretch gap-1.5 overflow-x-auto px-2 py-2 sm:gap-2 sm:px-3">
        <div className="flex shrink-0 items-center gap-1 border-r border-line pr-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-10 w-10"
            aria-label={t("prevPage")}
            title={t("prevPage")}
            onClick={goPrevious}
            disabled={view.kind === "cover" && !pageMode}
          >
            <ChevronLeftIcon className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant={pageMode ? "primary" : "ghost"}
            size="sm"
            className="h-10 px-2"
            aria-pressed={pageMode}
            aria-label={t("onePage")}
            title={t("onePage")}
            onClick={() => setPageMode(!pageMode)}
            disabled={view.kind === "cover"}
          >
            <PageIcon className="h-4 w-4" />
            <span className="hidden lg:inline">{t("onePage")}</span>
          </Button>
          <Button
            type="button"
            variant={!pageMode ? "primary" : "ghost"}
            size="sm"
            className="hidden h-10 px-2 sm:inline-flex"
            aria-pressed={!pageMode}
            aria-label={t("spread")}
            title={t("spread")}
            onClick={() => setPageMode(false)}
            disabled={view.kind === "cover"}
          >
            <SpreadIcon className="h-4 w-4" />
            <span className="hidden lg:inline">{t("spread")}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="hidden h-10 px-2 md:inline-flex"
            aria-label={t("overview")}
            title={t("overview")}
            onClick={() => setOverviewOpen(true)}
          >
            <GridIcon className="h-4 w-4" />
            <span className="hidden xl:inline">{t("overview")}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-10 w-10"
            aria-label={t("nextPage")}
            title={t("nextPage")}
            onClick={goNext}
          >
            <ChevronRightIcon className="h-4 w-4" />
          </Button>
        </div>

        <div
          className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto px-1"
          role="group"
          aria-label={t("pageStrip")}
        >
          <button
            type="button"
            aria-current={view.kind === "cover" ? "page" : undefined}
            className={`flex w-24 shrink-0 flex-col items-center gap-1 rounded-md p-1 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
              view.kind === "cover"
                ? "bg-brand-50 text-brand-800"
                : "text-ink-600 hover:bg-surface-muted"
            }`}
            onClick={() => setView({ kind: "cover" })}
          >
            <SpreadThumb spread={document.cover} photoUrls={photoUrls} className="w-16" />
            <span>{t("cover")}</span>
          </button>
          {document.spreads.map((spread, index) => {
            const selected = view.kind === "interior" && view.index === index;
            const from = index * (spread.pages.length === 3 ? 1 : spread.pages.length) + 1;
            const to = from + spread.pages.length - 1;
            return (
              <button
                key={spread.id}
                type="button"
                draggable
                aria-current={selected ? "page" : undefined}
                className={`flex w-24 shrink-0 flex-col items-center gap-1 rounded-md p-1 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                  selected ? "bg-brand-50 text-brand-800" : "text-ink-600 hover:bg-surface-muted"
                }`}
                onClick={() => setView({ kind: "interior", index })}
                onDragStart={(event) => {
                  event.dataTransfer.setData("application/x-luma-spread", String(index));
                  event.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const from = Number(event.dataTransfer.getData("application/x-luma-spread"));
                  if (Number.isInteger(from) && from !== index) {
                    setView({ kind: "interior", index: from });
                    moveSpread(index);
                  }
                }}
              >
                <SpreadThumb spread={spread} photoUrls={photoUrls} className="w-16" />
                <span>{t("pagesRange", { from: String(from), to: String(to) })}</span>
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1 border-l border-line pl-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-10 w-10"
            aria-label={t("addSpread")}
            title={t("addSpread")}
            onClick={addSpread}
          >
            <PlusIcon className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-10 w-10"
            aria-label={t("duplicateSpread")}
            title={t("duplicateSpread")}
            onClick={duplicateSpread}
            disabled={!activeSpread}
          >
            <CopyIcon className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-10 w-10 text-danger"
            aria-label={t("removeSpread")}
            title={t("removeSpread")}
            onClick={removeSpread}
            disabled={!activeSpread || document.spreads.length <= 1}
          >
            <TrashIcon className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="hidden h-10 w-10 sm:inline-flex"
            aria-label={t("moveSpreadBack")}
            title={t("moveSpreadBack")}
            onClick={() => view.kind === "interior" && moveSpread(view.index - 1)}
            disabled={view.kind !== "interior" || view.index <= 0}
          >
            <ChevronLeftIcon className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="hidden h-10 w-10 sm:inline-flex"
            aria-label={t("moveSpreadForward")}
            title={t("moveSpreadForward")}
            onClick={() => view.kind === "interior" && moveSpread(view.index + 1)}
            disabled={view.kind !== "interior" || view.index >= document.spreads.length - 1}
          >
            <ChevronRightIcon className="h-4 w-4" />
          </Button>
          <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="hidden h-10 w-10 sm:inline-flex"
            aria-label={t("zoomOut")}
            title={t("zoomOut")}
            onClick={() => setZoom(zoom - 0.1)}
          >
            <ZoomOutIcon className="h-4 w-4" />
          </Button>
          <button
            type="button"
            className="hidden min-w-12 rounded px-1 text-center text-[11px] font-semibold text-ink-700 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 lg:block"
            aria-label={`${Math.round(zoom * 100)}% — ${t("zoomFit")}`}
            title={t("zoomFit")}
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="hidden h-10 w-10 sm:inline-flex"
            aria-label={t("zoomIn")}
            title={t("zoomIn")}
            onClick={() => setZoom(zoom + 0.1)}
          >
            <ZoomInIcon className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant={guidesVisible ? "secondary" : "ghost"}
            size="icon"
            className="hidden h-10 w-10 lg:inline-flex"
            aria-label={guidesVisible ? t("guidesOn") : t("guidesOff")}
            aria-pressed={guidesVisible}
            title={guidesVisible ? t("guidesOn") : t("guidesOff")}
            onClick={toggleGuides}
          >
            <span className="text-[10px] font-bold">G</span>
          </Button>
        </div>
      </div>

      <OverviewDialog open={overviewOpen} onOpenChange={setOverviewOpen} photoUrls={photoUrls} />
    </footer>
  );
}

function OverviewDialog({
  open,
  onOpenChange,
  photoUrls,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  photoUrls: Map<string, string | null>;
}) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const setView = useEditorStore((state) => state.setView);
  if (!document) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t("overviewTitle")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-ink-700">{t("overviewBody")}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <button
            type="button"
            className="rounded-lg border border-line bg-surface-muted p-2 text-left hover:border-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            onClick={() => {
              setView({ kind: "cover" });
              onOpenChange(false);
            }}
          >
            <SpreadThumb spread={document.cover} photoUrls={photoUrls} className="w-full" />
            <span className="mt-1 block text-xs font-medium text-ink-800">{t("coverLabel")}</span>
          </button>
          {document.spreads.map((spread, index) => (
            <button
              key={spread.id}
              type="button"
              className="rounded-lg border border-line bg-surface-muted p-2 text-left hover:border-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              onClick={() => {
                setView({ kind: "interior", index });
                onOpenChange(false);
              }}
            >
              <SpreadThumb spread={spread} photoUrls={photoUrls} className="w-full" />
              <span className="mt-1 block text-xs font-medium text-ink-800">
                {t("spreadLabel")} {index + 1}
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
