"use client";

import { Button } from "@photobook/ui";
import { getBinding, getSize } from "@photobook/projects";
import Link from "next/link";
import { useState } from "react";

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
} from "@/components/editor/editor-icons";
import { EditorPreview } from "@/components/editor/editor-preview";
import { HistoryDialog } from "@/components/editor/editor-top-bar";
import { useEditorStore } from "@/components/editor/editor-store";

export function ProductionEditorTopBar({
  project,
  orderId,
  orderCode,
  projectTitle,
  onOpenRevisions,
  onOpenCustomerVersion,
}: {
  project: ProjectDetail;
  orderId: string;
  orderCode: string;
  projectTitle: string;
  onOpenRevisions: () => void;
  onOpenCustomerVersion: () => void;
}) {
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
  const [previewOpen, setPreviewOpen] = useState(false);

  const saveLabel =
    saveStatus === "saving"
      ? t("saving")
      : saveStatus === "unsaved"
        ? t("unsaved")
        : saveStatus === "offline"
          ? "Offline — reconnect to save"
          : saveStatus === "error"
            ? (saveMessage ?? t("saveError"))
            : t("saved");
  const productLabel = document
    ? `${document.product.sizeLabel ?? getSize(document.product.size).label} · ${
        getBinding(document.product.binding).label
      } · ${document.product.pageCount} pages`
    : "";

  return (
    <header className="relative z-20 flex min-h-14 min-w-0 items-center gap-1 overflow-hidden border-b border-line bg-surface-raised px-2 py-1.5 shadow-soft sm:gap-2 sm:px-3">
      <Link
        href={`/admin/orders/${orderId}`}
        className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-ink-800 transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        aria-label="Back to order"
        title="Back to order"
      >
        <ArrowLeftIcon className="h-4 w-4" />
        <span className="hidden xl:inline">Back to order</span>
      </Link>

      <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden />

      <span className="hidden shrink-0 rounded-full border border-brand-300 bg-brand-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-brand-800 sm:inline-flex">
        Production copy
      </span>

      <div className="ml-1 hidden min-w-0 flex-1 lg:block">
        <p className="truncate font-serif text-base font-semibold text-ink-950">
          {orderCode} · {projectTitle}
        </p>
        <p className="truncate text-[11px] text-ink-500">{productLabel}</p>
      </div>
      <div className="min-w-0 flex-1 lg:hidden">
        <p className="truncate text-sm font-semibold text-ink-950">{orderCode}</p>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-10 w-10 shrink-0"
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
        className="h-10 w-10 shrink-0"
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
        className="h-10 w-10 shrink-0"
        aria-label={t("history")}
        title={t("history")}
        onClick={() => setHistoryOpen(true)}
      >
        <HistoryIcon className="h-4 w-4" />
      </Button>

      <div
        className={`hidden min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-medium sm:flex ${
          saveStatus === "error"
            ? "border-danger/40 bg-red-50 text-danger"
            : "border-line bg-surface-muted text-ink-700"
        }`}
        role="status"
        aria-live="polite"
      >
        {saveStatus === "saved" ? (
          <CheckCircleIcon className="h-3.5 w-3.5 shrink-0 text-success" />
        ) : (
          <SaveIcon className="h-3.5 w-3.5 shrink-0 text-ink-500" />
        )}
        <span className="max-w-36 truncate">
          {saveLabel}
          {document ? ` · Rev ${document.revision}` : ""}
        </span>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-9 w-9 shrink-0"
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
        className="h-9 shrink-0 px-2"
        onClick={onOpenCustomerVersion}
        aria-label="Customer's final version"
        title="Customer's final version"
      >
        <EyeIcon className="h-4 w-4" />
        <span className="hidden xl:inline">Customer&apos;s final version</span>
      </Button>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="h-9 shrink-0 px-2"
        onClick={() => setPreviewOpen(true)}
        aria-label={t("preview")}
        title={t("preview")}
      >
        <EyeIcon className="h-4 w-4" />
        <span className="hidden xl:inline">{t("preview")}</span>
      </Button>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="h-9 shrink-0 px-2"
        onClick={onOpenRevisions}
        aria-label="Revisions & reset"
        title="Revisions & reset"
      >
        <SettingsIcon className="h-4 w-4" />
        <span className="hidden xl:inline">Revisions &amp; reset</span>
      </Button>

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
      <EditorPreview project={project} open={previewOpen} onOpenChange={setPreviewOpen} />
    </header>
  );
}
