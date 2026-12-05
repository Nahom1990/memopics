"use client";

import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from "@photobook/ui";
import type { HistoryItem } from "@photobook/document";
import { editorPricePlaceholder } from "@photobook/pricing";
import { getBinding, getCover, getSize } from "@photobook/projects";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

import { useCopy } from "@/components/client-copy";
import type { ProjectDetail } from "@/lib/project-client";

import {
  ArrowLeftIcon,
  CheckCircleIcon,
  EyeIcon,
  HistoryIcon,
  RedoIcon,
  SaveIcon,
  SettingsIcon,
  UndoIcon,
} from "./editor-icons";
import { useEditorStore } from "./editor-store";

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(date);
}

export function EditorTopBar({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const saveStatus = useEditorStore((state) => state.saveStatus);
  const saveMessage = useEditorStore((state) => state.saveMessage);
  const notice = useEditorStore((state) => state.notice);
  const canUndo = useEditorStore((state) => Boolean(state.history?.canUndo));
  const canRedo = useEditorStore((state) => Boolean(state.history?.canRedo));
  const undoLabel = useEditorStore((state) => state.history?.undoLabel ?? null);
  const redoLabel = useEditorStore((state) => state.history?.redoLabel ?? null);
  const executeUndo = useEditorStore((state) => state.undo);
  const executeRedo = useEditorStore((state) => state.redo);
  const historyOpen = useEditorStore((state) => state.historyOpen);
  const setHistoryOpen = useEditorStore((state) => state.setHistoryOpen);
  const historyItems = useEditorStore((state) => state.historyItems);
  const jumpToHistory = useEditorStore((state) => state.jumpToHistory);
  const requestSave = useEditorStore((state) => state.requestSave);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const price = useMemo(
    () =>
      editorPricePlaceholder({
        pageCount: document?.product.pageCount ?? 0,
        binding: document?.product.binding ?? "layflat",
      }),
    [document?.product.pageCount, document?.product.binding],
  );

  const saveLabel =
    saveStatus === "saving"
      ? t("saving")
      : saveStatus === "unsaved"
        ? t("unsaved")
        : saveStatus === "offline"
          ? t("savedOffline")
          : saveStatus === "error"
            ? (saveMessage ?? t("saveError"))
            : t("saved");

  return (
    <header className="relative z-20 flex min-h-14 min-w-0 items-center gap-1 overflow-hidden border-b border-line bg-surface-raised/95 px-2 py-1.5 shadow-soft backdrop-blur sm:gap-2 sm:px-3">
      <Link
        href={`/projects/${project.id}/mode`}
        className="inline-flex h-10 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-ink-800 transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        aria-label={t("back")}
        title={t("back")}
      >
        <ArrowLeftIcon className="h-4 w-4" />
        <span className="hidden xl:inline">{t("back")}</span>
      </Link>

      <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden />

      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-10 w-10"
        aria-label={undoLabel ? `${t("undo")}: ${undoLabel}` : t("undo")}
        title={undoLabel ? `${t("undo")}: ${undoLabel}` : t("undo")}
        disabled={!canUndo}
        onClick={executeUndo}
      >
        <UndoIcon className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-10 w-10"
        aria-label={redoLabel ? `${t("redo")}: ${redoLabel}` : t("redo")}
        title={redoLabel ? `${t("redo")}: ${redoLabel}` : t("redo")}
        disabled={!canRedo}
        onClick={executeRedo}
      >
        <RedoIcon className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-10 w-10"
        aria-label={t("history")}
        title={t("history")}
        onClick={() => setHistoryOpen(true)}
      >
        <HistoryIcon className="h-4 w-4" />
      </Button>

      <div className="ml-1 hidden min-w-0 flex-1 lg:block">
        <p className="truncate font-serif text-base font-semibold text-ink-950">{project.title}</p>
        <p className="truncate text-[11px] text-ink-500">
          {document
            ? `${getSize(document.product.size).label} · ${getBinding(document.product.binding).label} · ${document.product.pageCount} pages`
            : project.template?.name}
        </p>
      </div>
      <div className="flex-1 lg:hidden" />

      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-10 w-10"
        aria-label={t("settings")}
        title={t("settings")}
        onClick={() => setSettingsOpen(true)}
      >
        <SettingsIcon className="h-4 w-4" />
      </Button>

      <div
        className="hidden min-w-0 items-center gap-1.5 rounded-full border border-line bg-surface-muted px-2.5 py-1.5 text-[11px] font-medium text-ink-700 sm:flex"
        role="status"
        aria-live="polite"
      >
        {saveStatus === "saved" ? (
          <CheckCircleIcon className="h-3.5 w-3.5 text-success" />
        ) : (
          <SaveIcon className="h-3.5 w-3.5 text-ink-500" />
        )}
        <span className="max-w-32 truncate">{saveLabel}</span>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-9 w-9"
        aria-label={t("save")}
        title={t("save")}
        disabled={saveStatus === "saving"}
        onClick={requestSave}
      >
        <SaveIcon className="h-4 w-4" />
      </Button>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="hidden h-9 lg:inline-flex"
        onClick={() => setPreviewOpen(true)}
        title={t("previewSoon")}
      >
        <EyeIcon className="h-4 w-4" />
        {t("preview")}
      </Button>

      <div className="hidden items-center gap-2 rounded-md border border-line bg-surface-muted px-2.5 py-1.5 md:flex">
        <div className="text-right">
          <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-ink-500">
            {t("estimate")}
          </p>
          <p className="font-serif text-sm font-semibold leading-tight text-ink-950">
            {price.label}
          </p>
        </div>
      </div>

      <Button
        type="button"
        size="sm"
        className="h-9 px-3"
        disabled
        title={t("orderSoon")}
        aria-describedby="order-soon"
      >
        {t("order")}
      </Button>
      <span id="order-soon" className="sr-only">
        {t("orderSoon")}
      </span>

      <p className="sr-only" aria-live="polite">
        {saveLabel}
        {notice ? `. ${notice}` : ""}
      </p>

      <HistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        items={historyItems}
        onJump={jumpToHistory}
      />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} project={project} />
      <PreviewDialog open={previewOpen} onOpenChange={setPreviewOpen} />
    </header>
  );
}

function HistoryDialog({
  open,
  onOpenChange,
  items,
  onJump,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: HistoryItem[];
  onJump: (index: number) => void;
}) {
  const t = useCopy("editor");
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={t("historyTitle")}>
      <p className="text-sm text-ink-700">{t("historyBody")}</p>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
          {t("historyEmpty")}
        </p>
      ) : (
        <ol className="max-h-[50vh] space-y-1 overflow-y-auto pr-1">
          <li>
            <button
              type="button"
              className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm text-ink-700 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              onClick={() => onJump(0)}
            >
              <span>{t("start")}</span>
            </button>
          </li>
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${item.current ? "bg-brand-50 font-semibold text-brand-800" : "text-ink-800"}`}
                onClick={() => onJump(item.index)}
                aria-current={item.current ? "step" : undefined}
              >
                <span className="min-w-0 truncate">{item.label}</span>
                <span className="shrink-0 text-[11px] text-ink-500">{formatTime(item.at)}</span>
              </button>
            </li>
          ))}
          <li className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-500">
            {t("current")}
          </li>
        </ol>
      )}
    </DialogShell>
  );
}

function SettingsDialog({
  open,
  onOpenChange,
  project,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectDetail;
}) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const product = document?.product;
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={t("projectSettings")}>
      <p className="text-sm leading-relaxed text-ink-700">{t("projectSettingsBody")}</p>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 rounded-lg border border-line bg-surface-muted p-4 text-sm">
        <dt className="text-ink-500">{t("format")}</dt>
        <dd className="font-medium text-ink-950">{project.template?.name ?? "Custom book"}</dd>
        <dt className="text-ink-500">{t("size")}</dt>
        <dd className="font-medium text-ink-950">{product ? getSize(product.size).label : "—"}</dd>
        <dt className="text-ink-500">{t("binding")}</dt>
        <dd className="font-medium text-ink-950">
          {product ? getBinding(product.binding).label : "—"}
        </dd>
        <dt className="text-ink-500">{t("coverType")}</dt>
        <dd className="font-medium text-ink-950">
          {product ? getCover(product.coverType).label : "—"}
        </dd>
        <dt className="text-ink-500">{t("pages")}</dt>
        <dd className="font-medium text-ink-950">{product?.pageCount ?? "—"}</dd>
      </dl>
      <p className="text-xs leading-relaxed text-ink-500">{t("shortcutsBody")}</p>
    </DialogShell>
  );
}

function PreviewDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useCopy("editor");
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={t("preview")}>
      <div className="rounded-xl border border-dashed border-brand-300 bg-brand-50 p-6 text-center">
        <EyeIcon className="mx-auto h-9 w-9 text-brand-700" />
        <p className="mt-3 text-sm font-medium text-brand-900">{t("previewSoon")}</p>
      </div>
    </DialogShell>
  );
}

function DialogShell({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
