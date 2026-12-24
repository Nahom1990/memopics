"use client";

import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from "@photobook/ui";
import { autofillDocument, type HistoryItem } from "@photobook/document";
import { getBinding, getCover, getSize } from "@photobook/projects";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { useCopy } from "@/components/client-copy";
import { formatMoney } from "@/lib/price";
import {
  deleteProjectEvents,
  listDocumentVersions,
  restoreDocumentVersion,
  setProjectAutoFill,
  setProjectStaffLock,
  type ProjectDetail,
  type SavedDocumentVersion,
} from "@/lib/project-client";
import { useQuoteEstimate } from "@/lib/use-quote-estimate";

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
import { EditorPreflight } from "./editor-preflight";
import { EditorPreview } from "./editor-preview";
import { restartEditorTour } from "./editor-tour";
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
  const preflightOpen = useEditorStore((state) => state.preflightOpen);
  const setPreflightOpen = useEditorStore((state) => state.setPreflightOpen);
  const setSizeDialogOpen = useEditorStore((state) => state.setSizeDialogOpen);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const product = document?.product ?? null;
  const estimate = useQuoteEstimate(
    product
      ? {
          pageCount: product.pageCount,
          size: product.size,
          binding: product.binding,
          cover: product.coverType,
        }
      : null,
  );
  const priceLabel =
    estimate.status === "ready"
      ? t("estimateFrom", {
          price: formatMoney(estimate.quote.totalMinor, {
            currency: estimate.quote.currency,
            locale: estimate.quote.locale,
          }),
        })
      : estimate.status === "loading"
        ? t("estimateLoading")
        : estimate.status === "unavailable"
          ? t("estimateUnavailable")
          : t("quoteAtCheckout");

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

      <button
        type="button"
        onClick={() => setSizeDialogOpen(true)}
        disabled={project.status !== "draft" || project.staffLocked}
        aria-label={`Change book size, ${
          document
            ? (document.product.sizeLabel ?? getSize(document.product.size).label)
            : "Book size"
        }`}
        title={
          project.status !== "draft"
            ? "Archived books cannot change size."
            : project.staffLocked
              ? "A designer has locked this book while reviewing it."
              : "Change book size"
        }
        className="inline-flex h-9 max-w-36 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface-muted px-2.5 text-[11px] font-semibold text-ink-800 hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="truncate">
          {document
            ? (document.product.sizeLabel ?? getSize(document.product.size).label)
            : "Book size"}
        </span>
        <span aria-hidden className="text-ink-500">
          ▾
        </span>
      </button>

      <div className="ml-1 hidden min-w-0 flex-1 lg:block">
        <p className="truncate font-serif text-base font-semibold text-ink-950">{project.title}</p>
        <p className="truncate text-[11px] text-ink-500">
          {document
            ? `${document.product.sizeLabel ?? getSize(document.product.size).label} · ${getBinding(document.product.binding).label} · ${document.product.pageCount} pages`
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
        variant="ghost"
        size="sm"
        className="h-9"
        onClick={() => setPreflightOpen(true)}
        aria-label={t("preflight")}
        title={t("preflightTitle")}
      >
        <CheckCircleIcon className="h-4 w-4" />
        <span className="hidden xl:inline">{t("preflight")}</span>
      </Button>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="inline-flex h-9"
        onClick={() => setPreviewOpen(true)}
        aria-label={t("preview")}
        title={t("preview")}
      >
        <EyeIcon className="h-4 w-4" />
        <span className="hidden xl:inline">{t("preview")}</span>
      </Button>

      <div className="hidden items-center gap-2 rounded-md border border-line bg-surface-muted px-2.5 py-1.5 md:flex">
        <div className="text-right">
          <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-ink-500">
            {t("estimate")}
          </p>
          <p className="font-serif text-sm font-semibold leading-tight text-ink-950">
            {priceLabel}
          </p>
        </div>
      </div>

      <Button
        type="button"
        size="sm"
        className="h-9 px-3"
        disabled={Boolean(project.orderLocked)}
        onClick={() => setPreflightOpen(true)}
        title={project.orderLocked ? t("orderReadOnly") : t("preflightTitle")}
      >
        {t("order")}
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
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        project={project}
        onOpenVersions={() => {
          setSettingsOpen(false);
          setVersionsOpen(true);
        }}
      />
      <VersionsDialog
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        project={project}
        onOpenSettings={() => {
          setVersionsOpen(false);
          setSettingsOpen(true);
        }}
      />
      <EditorPreflight project={project} open={preflightOpen} onOpenChange={setPreflightOpen} />
      <EditorPreview project={project} open={previewOpen} onOpenChange={setPreviewOpen} />
    </header>
  );
}

export function HistoryDialog({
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
  const milestones = useEditorStore((state) => state.document?.milestones ?? []);
  const nameMilestone = useEditorStore((state) => state.nameMilestone);
  const removeMilestone = useEditorStore((state) => state.removeMilestone);
  const [draft, setDraft] = useState("");
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={t("historyTitle")}>
      <p className="text-sm text-ink-700">{t("historyBody")}</p>
      <div className="mt-3 flex gap-2">
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t("milestonePlaceholder")}
          aria-label={t("milestoneName")}
          maxLength={120}
          className="min-w-0 flex-1 rounded-md border border-line bg-surface-raised px-2 py-1.5 text-xs text-ink-900"
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !draft.trim()) return;
            nameMilestone(draft);
            setDraft("");
          }}
        />
        <Button
          type="button"
          size="sm"
          disabled={!draft.trim()}
          onClick={() => {
            nameMilestone(draft);
            setDraft("");
          }}
        >
          {t("saveMilestone")}
        </Button>
      </div>
      {milestones.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {milestones.map((milestone) => (
            <li
              key={milestone.id}
              className="border-amber-200 bg-amber-50 text-amber-950 flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-xs"
            >
              <button
                type="button"
                onClick={() => onJump(milestone.step)}
                className="min-w-0 flex-1 truncate text-left font-semibold hover:underline"
              >
                ★ {milestone.label}
              </button>
              <button
                type="button"
                onClick={() => removeMilestone(milestone.id)}
                className="text-amber-900 hover:bg-amber-100 shrink-0 rounded px-1 text-[10px] font-semibold"
                aria-label={t("removeMilestone", { name: milestone.label })}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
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
                <span className="min-w-0 truncate">
                  {item.milestone ? <span aria-hidden>★ </span> : null}
                  {item.label}
                  {item.milestone ? (
                    <span className="text-amber-700 ml-1 text-[10px] font-normal">
                      {item.milestone}
                    </span>
                  ) : null}
                </span>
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
  onOpenVersions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectDetail;
  onOpenVersions: () => void;
}) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const replaceDocument = useEditorStore((state) => state.replaceDocument);
  const product = document?.product;
  const [eventState, setEventState] = useState<"idle" | "deleting" | "deleted" | "error">("idle");
  const [fillState, setFillState] = useState<"idle" | "filling" | "done" | "error">("idle");
  const [autoFill, setAutoFill] = useState(project.autoFill);
  const [locked, setLocked] = useState(project.staffLocked);
  const [lockState, setLockState] = useState<"idle" | "saving" | "error">("idle");
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={t("projectSettings")}>
      <p className="text-sm leading-relaxed text-ink-700">{t("projectSettingsBody")}</p>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 rounded-lg border border-line bg-surface-muted p-4 text-sm">
        <dt className="text-ink-500">{t("format")}</dt>
        <dd className="font-medium text-ink-950">{project.template?.name ?? "Custom book"}</dd>
        <dt className="text-ink-500">{t("size")}</dt>
        <dd className="font-medium text-ink-950">
          <span className="flex flex-wrap items-center gap-2">
            <span>{product ? (product.sizeLabel ?? getSize(product.size).label) : "—"}</span>
            <button
              type="button"
              disabled={project.status !== "draft" || project.staffLocked}
              title={
                project.status !== "draft"
                  ? "Archived books cannot change size."
                  : project.staffLocked
                    ? "A designer has locked this book while reviewing it."
                    : "Change book size"
              }
              onClick={() => {
                onOpenChange(false);
                useEditorStore.getState().setSizeDialogOpen(true);
              }}
              className="rounded-md border border-line bg-surface-raised px-2 py-1 text-[11px] font-semibold text-ink-800 hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
            >
              Change book size
            </button>
          </span>
          {project.status !== "draft" ? (
            <span className="mt-1 block text-[10px] font-normal text-ink-500">
              Archived books cannot change size.
            </span>
          ) : project.staffLocked ? (
            <span className="mt-1 block text-[10px] font-normal text-ink-500">
              A designer has locked this book while reviewing it.
            </span>
          ) : null}
        </dd>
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
      <div className="mt-4 rounded-lg border border-line p-3">
        <p className="text-xs font-semibold text-ink-800">{t("autoFillTitle")}</p>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-600">{t("autoFillBody")}</p>
        <label className="mt-3 flex items-start gap-2 text-xs font-medium text-ink-800">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4"
            checked={autoFill}
            onChange={(event) => {
              const next = event.target.checked;
              setAutoFill(next);
              void setProjectAutoFill(project.id, next).catch(() => setAutoFill(!next));
            }}
          />
          {autoFill ? t("autoFillOn") : t("autoFillOff")}
        </label>
        <button
          type="button"
          disabled={fillState === "filling" || !document}
          onClick={() => {
            if (!document) return;
            const photos = project.photos
              .filter((photo) => photo.state === "ready" || photo.state === "warning")
              .map((photo) => ({
                id: photo.id,
                width: photo.width,
                height: photo.height,
                capturedAt: photo.capturedAt,
                createdAt: photo.createdAt,
                blurScore: photo.blurScore,
                warnings: photo.warnings,
                ...(photo.dpi[document.product.size]?.dpi
                  ? { dpi: photo.dpi[document.product.size]!.dpi }
                  : {}),
              }));
            setFillState("filling");
            try {
              const result = autofillDocument(document, photos, {
                title: project.title,
                mode: "auto",
              });
              replaceDocument(result.document, "Auto-fill photos");
              setFillState("done");
            } catch {
              setFillState("error");
            }
          }}
          className="mt-2 w-full rounded-md bg-brand-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
        >
          {fillState === "filling" ? t("autoFillRunning") : t("autoFillNow")}
        </button>
        {fillState === "done" ? (
          <p role="status" className="mt-1 text-[11px] text-success">
            {t("autoFillDone")}
          </p>
        ) : null}
        {fillState === "error" ? (
          <p role="alert" className="mt-1 text-[11px] text-danger">
            {t("autoFillFailed")}
          </p>
        ) : null}
      </div>
      {project.staffMode || locked ? (
        <div className="border-amber-200 bg-amber-50 mt-4 rounded-lg border p-3">
          <p className="text-amber-950 text-xs font-semibold">{t("reviewLockTitle")}</p>
          <p className="text-amber-900 mt-1 text-[11px] leading-relaxed">{t("reviewLockBody")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={lockState === "saving"}
              onClick={() => {
                const next = !locked;
                setLockState("saving");
                setProjectStaffLock(project.id, next)
                  .then(() => {
                    setLocked(next);
                    setLockState("idle");
                  })
                  .catch(() => setLockState("error"));
              }}
              className="border-amber-300 text-amber-950 rounded-md border bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
            >
              {lockState === "saving" ? t("saving") : locked ? t("reviewUnlock") : t("reviewLock")}
            </button>
            <button
              type="button"
              onClick={onOpenVersions}
              className="border-amber-300 text-amber-950 rounded-md border bg-white px-3 py-1.5 text-xs font-semibold"
            >
              {t("versionHistory")}
            </button>
          </div>
          {lockState === "error" ? (
            <p role="alert" className="mt-1 text-[11px] text-danger">
              {t("reviewLockError")}
            </p>
          ) : null}
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => {
          onOpenChange(false);
          restartEditorTour();
        }}
        className="mt-3 w-full rounded-md border border-line px-3 py-2 text-xs font-semibold text-ink-800 hover:bg-surface-muted"
      >
        {t("restartTour")}
      </button>
      <p className="mt-2 text-xs leading-relaxed text-ink-500">{t("shortcutsBody")}</p>
      <div className="mt-4 rounded-lg border border-line p-3">
        <p className="text-xs font-semibold text-ink-800">{t("usageDataTitle")}</p>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-600">{t("usageDataBody")}</p>
        <button
          type="button"
          disabled={eventState === "deleting"}
          onClick={() => {
            setEventState("deleting");
            deleteProjectEvents(project.id)
              .then(() => setEventState("deleted"))
              .catch(() => setEventState("error"));
          }}
          className="mt-2 rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-ink-800 disabled:opacity-60"
        >
          {eventState === "deleting"
            ? t("deleting")
            : eventState === "deleted"
              ? t("usageDataDeleted")
              : t("usageDataDelete")}
        </button>
        {eventState === "error" ? (
          <p role="alert" className="mt-1 text-[11px] text-danger">
            {t("usageDataDeleteError")}
          </p>
        ) : null}
      </div>
    </DialogShell>
  );
}

function VersionsDialog({
  open,
  onOpenChange,
  project,
  onOpenSettings,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectDetail;
  onOpenSettings: () => void;
}) {
  const t = useCopy("editor");
  const replaceDocumentFromServer = useEditorStore((state) => state.replaceDocumentFromServer);
  const [items, setItems] = useState<SavedDocumentVersion[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [restoring, setRestoring] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const loadingTimer = window.setTimeout(() => {
      if (!cancelled) setState("loading");
    }, 0);
    listDocumentVersions(project.id)
      .then((next) => {
        if (cancelled) return;
        setItems(next);
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
      window.clearTimeout(loadingTimer);
    };
  }, [open, project.id]);

  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={t("versionHistoryTitle")}>
      <p className="text-sm leading-relaxed text-ink-700">{t("versionHistoryBody")}</p>
      {message ? (
        <p
          role="status"
          className="mt-2 rounded-md bg-surface-muted px-3 py-2 text-xs text-ink-800"
        >
          {message}
        </p>
      ) : null}
      {state === "loading" ? (
        <p className="mt-3 text-sm text-ink-600">{t("versionHistoryLoading")}</p>
      ) : state === "error" ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {t("versionHistoryError")}
        </p>
      ) : items.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
          {t("versionHistoryEmpty")}
        </p>
      ) : (
        <ul className="mt-3 max-h-[48vh] space-y-1 overflow-y-auto pr-1">
          {items.map((item) => (
            <li
              key={item.revision}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2 text-sm"
            >
              <span className="min-w-0">
                <span className="block font-medium text-ink-950">
                  {t("versionRevision", { revision: item.revision })}
                </span>
                <span className="block text-[11px] text-ink-500">
                  {item.label} · {formatTime(item.createdAt)}
                </span>
              </span>
              <button
                type="button"
                disabled={restoring !== null}
                onClick={() => {
                  if (!window.confirm(t("versionRestoreConfirm", { revision: item.revision }))) {
                    return;
                  }
                  setRestoring(item.revision);
                  setMessage(null);
                  restoreDocumentVersion(project.id, item.revision)
                    .then((saved) => {
                      replaceDocumentFromServer(saved.document);
                      setMessage(t("versionRestored", { revision: saved.revision }));
                    })
                    .catch(() => setMessage(t("versionRestoreError")))
                    .finally(() => setRestoring(null));
                }}
                className="rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-ink-800 hover:bg-surface-muted disabled:opacity-60"
              >
                {restoring === item.revision ? t("versionRestoring") : t("versionRestore")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onOpenSettings}
          className="rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-ink-800 hover:bg-surface-muted"
        >
          {t("projectSettings")}
        </button>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="rounded-md bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white"
        >
          {t("done")}
        </button>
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
