"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  assertDocumentSize,
  createStarterDocument,
  fillTemplateDocument,
  migrateDocument,
  type PhotoBookDocument,
} from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@photobook/ui";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useCopy } from "@/components/client-copy";
import { duplicateProject } from "@/lib/order-client";
import {
  changeProjectSize,
  DocumentConflictError,
  fetchDocument,
  fetchProject,
  problemMessage,
  loadPrintSettings,
  saveDocument,
  SizeChangeConflictError,
  type ProjectDetail,
  type ProjectSizeChangeResult,
  type SavedDocument,
} from "@/lib/project-client";

import { EditorBottomBar } from "./editor-bottom-bar";
import { EditorCanvas } from "./editor-canvas";
import { useEditorPanShortcuts } from "./editor-pan-shortcuts";
import { EditorInspector } from "./editor-inspector";
import { EditorLeftRail } from "./editor-left-rail";
import { EditorLoading } from "./editor-loading";
import { EditorMobile } from "./editor-mobile";
import { EditorShortcuts, useShortcutHelp } from "./editor-shortcuts";
import { useEditorStore } from "./editor-store";
import { EditorTools } from "./editor-tools";
import { EditorSizeChangeDialog, EditorSizeChangeNotice } from "./editor-size-change";
import { EditorTopBar } from "./editor-top-bar";
import { EditorTour } from "./editor-tour";
import { useMediaQuery } from "./use-media-query";

const fallbackConfig: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

interface LocalSnapshot {
  document: PhotoBookDocument;
  revision: number;
  pending: boolean;
  savedAt: string;
}

function localKey(projectId: string): string {
  return `luma:editor:${projectId}`;
}

function readLocalSnapshot(projectId: string): LocalSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(localKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    const envelope =
      parsed && typeof parsed === "object" && "document" in parsed
        ? (parsed as {
            document?: unknown;
            revision?: unknown;
            pending?: unknown;
            savedAt?: unknown;
          })
        : { document: parsed };
    const document = migrateDocument(envelope.document);
    if (document.projectId !== projectId) return null;
    return {
      document,
      revision: typeof envelope.revision === "number" ? envelope.revision : document.revision,
      pending: envelope.pending !== false,
      savedAt: typeof envelope.savedAt === "string" ? envelope.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function writeLocalSnapshot(
  projectId: string,
  document: PhotoBookDocument,
  pending: boolean,
): void {
  try {
    window.localStorage.setItem(
      localKey(projectId),
      JSON.stringify({
        document,
        revision: document.revision,
        pending,
        savedAt: new Date().toISOString(),
      } satisfies LocalSnapshot),
    );
  } catch {
    // A full or blocked storage area must not stop the editor.
  }
}

function templateNeedsAutofill(document: PhotoBookDocument): boolean {
  if (!document.template) return false;
  const frames = [document.cover, ...document.spreads].flatMap((spread) =>
    spread.elements.filter(
      (element) => element.type === "photo-frame" && element.templateSlot === "photo",
    ),
  );
  return (
    frames.length > 0 &&
    frames.every((element) => element.type === "photo-frame" && !element.photoId)
  );
}

function starterDocument(project: ProjectDetail, projectId: string): PhotoBookDocument {
  const photos = project.photos
    .filter((photo) => photo.state === "ready" || photo.state === "warning")
    .map((photo) => ({
      id: photo.id,
      width: photo.width ?? 1600,
      height: photo.height ?? 1200,
    }));
  try {
    return createStarterDocument({
      projectId,
      title: project.title,
      config: project.productConfig ?? fallbackConfig,
      photos,
    });
  } catch {
    return createStarterDocument({
      projectId,
      title: project.title,
      config: fallbackConfig,
      photos,
    });
  }
}

export function EditorWorkspace({ projectId }: { projectId: string }) {
  const t = useCopy("editor");
  const tRef = useRef(t);
  const initialized = useRef<string | null>(null);
  const needsSaveRef = useRef(false);
  const baseRevisionRef = useRef(0);
  const savingRef = useRef(false);
  const savePromiseRef = useRef<Promise<boolean> | null>(null);
  const serverProductConfigRef = useRef<ProductConfig | null>(null);
  const isPhone = useMediaQuery("(max-width: 767px)");
  const [shortcutsOpen, setShortcutsOpen] = useShortcutHelp();
  useEditorPanShortcuts();
  const bookDocument = useEditorStore((state) => state.document);
  const saveStatus = useEditorStore((state) => state.saveStatus);
  const notice = useEditorStore((state) => state.notice);
  const setSaveStatus = useEditorStore((state) => state.setSaveStatus);
  const saveRequest = useEditorStore((state) => state.saveRequest);
  const sizeDialogOpen = useEditorStore((state) => state.sizeDialogOpen);
  const setSizeDialogOpen = useEditorStore((state) => state.setSizeDialogOpen);
  const queryClient = useQueryClient();
  const [conflict, setConflict] = useState<{
    remote: SavedDocument | null;
    currentRevision: number;
  } | null>(null);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const projectQuery = useQuery({
    queryKey: ["project", projectId, "editor"],
    queryFn: () => fetchProject(projectId),
    retry: 1,
    refetchOnWindowFocus: true,
    refetchInterval: 4 * 60 * 1000,
  });

  const [duplicating, setDuplicating] = useState(false);
  const [duplicateError, setDuplicateError] = useState<string | null>(null);
  const orderLocked = Boolean(projectQuery.data?.orderLocked);

  async function duplicate() {
    if (!projectQuery.data || duplicating) return;
    setDuplicating(true);
    setDuplicateError(null);
    try {
      const copy = await duplicateProject(projectQuery.data.id);
      window.location.assign(`/projects/${copy.id}/editor`);
    } catch (cause) {
      setDuplicateError(
        cause instanceof Error ? cause.message : "Could not duplicate this project.",
      );
      setDuplicating(false);
    }
  }

  const documentQuery = useQuery({
    queryKey: ["document", projectId],
    queryFn: () => fetchDocument(projectId),
    retry: 1,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const printSettingsQuery = useQuery({
    queryKey: ["print-settings"],
    queryFn: loadPrintSettings,
    retry: 1,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (printSettingsQuery.isPending) return;
    if (!projectQuery.data || documentQuery.isLoading) return;
    if (initialized.current === projectId) return;
    initialized.current = projectId;
    const project = projectQuery.data;
    const server = documentQuery.data ?? null;
    const local = readLocalSnapshot(projectId);
    let chosen: PhotoBookDocument;
    let pending = false;
    let baseRevision = server?.revision ?? 0;

    if (server) {
      const localWins =
        local &&
        (local.document.revision > server.revision ||
          (local.pending && local.document.revision >= server.revision));
      chosen = localWins && local ? local.document : server.document;
      pending = Boolean(localWins);
      baseRevision = server.revision;

      const readyPhotos = project.photos
        .filter((photo) => photo.state === "ready" || photo.state === "warning")
        .map((photo) => ({
          id: photo.id,
          width: photo.width,
          height: photo.height,
          createdAt: photo.createdAt,
          capturedAt: photo.capturedAt,
          blurScore: photo.blurScore,
          warnings: photo.warnings,
          ...(photo.dpi[project.productConfig?.size ?? "20x20"]?.dpi
            ? { dpi: photo.dpi[project.productConfig?.size ?? "20x20"]!.dpi }
            : {}),
        }));
      if (!local && project.autoFill && templateNeedsAutofill(chosen) && readyPhotos.length > 0) {
        try {
          chosen = fillTemplateDocument(chosen, {
            projectId,
            title: project.title,
            config: project.productConfig ?? fallbackConfig,
            photos: readyPhotos,
            mode: "auto",
            ...(chosen.template?.version ? { templateVersion: chosen.template.version } : {}),
          });
          pending = true;
        } catch {
          // A malformed legacy template must not block the customer's editor.
        }
      }
    } else if (local) {
      chosen = local.document;
      pending = true;
    } else {
      chosen = starterDocument(project, projectId);
      pending = true;
    }

    baseRevisionRef.current = baseRevision;
    needsSaveRef.current = pending;
    serverProductConfigRef.current = project.productConfig ?? fallbackConfig;
    useEditorStore.getState().initialize(projectId, chosen, projectQuery.data?.title ?? null);
    writeLocalSnapshot(projectId, chosen, pending);
    if (!pending) setSaveStatus("saved");
    else setSaveStatus(navigator.onLine ? "unsaved" : "offline");
  }, [
    documentQuery.data,
    documentQuery.isLoading,
    printSettingsQuery.isPending,
    projectId,
    projectQuery.data,
    setSaveStatus,
  ]);

  const flushSave = useCallback(
    (force = false): Promise<boolean> => {
      const previous = savePromiseRef.current;
      const run = async (): Promise<boolean> => {
        if (previous) {
          try {
            await previous;
          } catch {
            // The previous save reports its own error; continue with the latest state.
          }
        }
        const state = useEditorStore.getState();
        if (!state.document || state.projectId !== projectId) return true;
        if (!force && !needsSaveRef.current && !state.history?.isDirty) return true;
        if (!navigator.onLine) {
          needsSaveRef.current = true;
          writeLocalSnapshot(projectId, state.document, true);
          setSaveStatus("offline");
          return false;
        }

        savingRef.current = true;
        const snapshot = state.document;
        let savedOk = false;
        setSaveStatus("saving");
        const serverConfig = serverProductConfigRef.current;
        const sizeChangedFromServer = Boolean(
          serverConfig && snapshot.product.size !== serverConfig.size,
        );
        try {
          assertDocumentSize(snapshot);
          if (sizeChangedFromServer && serverConfig) {
            // Undo/redo across a persisted size change must update the server
            // product configuration through the validated size-change endpoint.
            const result = await changeProjectSize(projectId, {
              config: { ...serverConfig, size: snapshot.product.size },
              document: snapshot,
              baseRevision: baseRevisionRef.current,
            });
            baseRevisionRef.current = result.saved.revision;
            needsSaveRef.current = false;
            serverProductConfigRef.current = result.project.productConfig ?? {
              ...serverConfig,
              size: result.saved.document.product.size,
            };
            const current = useEditorStore.getState();
            if (current.document === snapshot) {
              current.markSavedDocument(result.saved.document);
              current.setSizeChangeReview(null);
              writeLocalSnapshot(projectId, result.saved.document, false);
              setSaveStatus("saved");
            } else {
              current.markSavedBase(result.saved.document);
              needsSaveRef.current = true;
              writeLocalSnapshot(projectId, current.document ?? result.saved.document, true);
              setSaveStatus(navigator.onLine ? "unsaved" : "offline");
              if (navigator.onLine) current.requestSave();
            }
            queryClient.setQueryData(["document", projectId], result.saved);
            queryClient.setQueryData(["project", projectId, "editor"], result.project);
            void queryClient.invalidateQueries({ queryKey: ["projects"] });
            void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
            void queryClient.invalidateQueries({ queryKey: ["project", projectId, "share"] });
            void queryClient.invalidateQueries({ queryKey: ["project", projectId, "preview"] });
            savedOk = true;
          } else {
            const patches =
              !needsSaveRef.current && state.history?.isDirty
                ? state.history.autosavePatches()
                : [];
            const saved = await saveDocument({
              projectId,
              document: snapshot,
              baseRevision: baseRevisionRef.current,
              patches,
            });
            baseRevisionRef.current = saved.revision;
            needsSaveRef.current = false;
            const current = useEditorStore.getState();
            if (current.document === snapshot) {
              current.markSavedDocument(saved.document);
              writeLocalSnapshot(projectId, saved.document, false);
              setSaveStatus("saved");
            } else {
              // Edits landed while the request was in flight. Keep them, record the
              // newly saved document as the patch base, and queue the next save.
              current.markSavedBase(saved.document);
              needsSaveRef.current = true;
              writeLocalSnapshot(projectId, current.document ?? saved.document, true);
              setSaveStatus(navigator.onLine ? "unsaved" : "offline");
              if (navigator.onLine) current.requestSave();
            }
            savedOk = true;
          }
        } catch (cause) {
          if (cause instanceof DocumentConflictError || cause instanceof SizeChangeConflictError) {
            setConflict({ remote: cause.remote, currentRevision: cause.currentRevision });
            setSaveStatus("error", tRef.current("conflictMessage"));
          } else {
            needsSaveRef.current = true;
            writeLocalSnapshot(projectId, useEditorStore.getState().document ?? snapshot, true);
            setSaveStatus(
              "error",
              cause instanceof Error ? cause.message : tRef.current("saveError"),
            );
          }
        } finally {
          savingRef.current = false;
        }
        return savedOk;
      };
      const promise = run();
      savePromiseRef.current = promise;
      void promise.finally(() => {
        if (savePromiseRef.current === promise) savePromiseRef.current = null;
      });
      return promise;
    },
    [projectId, queryClient, setSaveStatus],
  );

  const handleSizeApplied = useCallback(
    (result: ProjectSizeChangeResult) => {
      baseRevisionRef.current = result.saved.revision;
      needsSaveRef.current = false;
      serverProductConfigRef.current =
        result.project.productConfig ?? serverProductConfigRef.current;
      writeLocalSnapshot(projectId, result.saved.document, false);
      queryClient.setQueryData(["document", projectId], result.saved);
      queryClient.setQueryData(["project", projectId, "editor"], result.project);
      setSaveStatus("saved");
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["project", projectId, "share"] });
      void queryClient.invalidateQueries({ queryKey: ["project", projectId, "preview"] });
    },
    [projectId, queryClient, setSaveStatus],
  );

  useEffect(() => {
    if (!bookDocument) return;
    const state = useEditorStore.getState();
    if (!needsSaveRef.current && !state.history?.isDirty) return;
    writeLocalSnapshot(projectId, bookDocument, true);
    setSaveStatus(navigator.onLine ? "unsaved" : "offline");
    if (!navigator.onLine) return;
    const timer = window.setTimeout(() => void flushSave(), 800);
    return () => window.clearTimeout(timer);
  }, [bookDocument, flushSave, projectId, setSaveStatus]);

  useEffect(() => {
    // The request counter is an event from the editor store; flushSave owns save status changes.
    if (saveRequest > 0) void flushSave(true);
  }, [flushSave, saveRequest]);

  useEffect(() => {
    function onOnline() {
      if (needsSaveRef.current || useEditorStore.getState().history?.isDirty) {
        void flushSave(true);
      }
    }
    function onOffline() {
      setSaveStatus("offline");
    }
    function onBeforeUnload() {
      const state = useEditorStore.getState();
      if (state.document) writeLocalSnapshot(projectId, state.document, needsSaveRef.current);
    }
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [flushSave, projectId, setSaveStatus]);

  useEffect(() => {
    const previousOverflow = window.document.body.style.overflow;
    const inerted: Array<{ element: HTMLElement; had: boolean }> = [];
    window.document.body.style.overflow = "hidden";
    window.document.querySelectorAll<HTMLElement>("header, footer").forEach((element) => {
      if (element.closest("[data-editor]")) return;
      inerted.push({ element, had: element.hasAttribute("inert") });
      element.setAttribute("inert", "");
    });
    return () => {
      window.document.body.style.overflow = previousOverflow;
      for (const entry of inerted) {
        if (!entry.had) entry.element.removeAttribute("inert");
      }
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
          target.isContentEditable ||
          target.closest('[role="dialog"]'))
      ) {
        return;
      }
      const store = useEditorStore.getState();
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (mod && key === "z") {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (mod && key === "y") {
        event.preventDefault();
        store.redo();
        return;
      }
      if (mod && key === "d") {
        event.preventDefault();
        store.duplicateSelected();
        return;
      }
      if (mod && key === "c") {
        event.preventDefault();
        store.copySelected();
        return;
      }
      if (mod && key === "v") {
        event.preventDefault();
        store.paste();
        return;
      }
      if (mod && (key === "=" || key === "+")) {
        event.preventDefault();
        store.setZoom(store.zoom + 0.1);
        return;
      }
      if (mod && key === "-") {
        event.preventDefault();
        store.setZoom(store.zoom - 0.1);
        return;
      }
      if (key === "delete" || key === "backspace") {
        if (store.selectedIds.length === 0) return;
        event.preventDefault();
        store.removeSelected();
        return;
      }
      if (key === "escape") {
        store.clearSelection();
        store.setNotice(null);
        return;
      }
      if (key === "l" && !mod) {
        store.toggleLockSelected();
        return;
      }
      if (key === "g" && !mod) {
        store.toggleGuides();
        return;
      }
      if (key === "pagedown") {
        event.preventDefault();
        store.goNext();
        return;
      }
      if (key === "pageup") {
        event.preventDefault();
        store.goPrevious();
        return;
      }
      if (key.startsWith("arrow")) {
        if (store.selectedIds.length === 0) return;
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        if (event.altKey) {
          if (key === "arrowleft") store.resizeSelectedText(-step, 0);
          if (key === "arrowright") store.resizeSelectedText(step, 0);
          if (key === "arrowup") store.resizeSelectedText(0, -step);
          if (key === "arrowdown") store.resizeSelectedText(0, step);
          return;
        }
        if (key === "arrowleft") store.nudge(-step, 0);
        if (key === "arrowright") store.nudge(step, 0);
        if (key === "arrowup") store.nudge(0, -step);
        if (key === "arrowdown") store.nudge(0, step);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (projectQuery.isLoading) return <EditorLoading label={t("preparing")} />;

  if (projectQuery.isError || !projectQuery.data) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-surface-warm px-5">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface-raised p-7 text-center shadow-book">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Luma</p>
          <h1 className="mt-3 font-serif text-2xl font-semibold text-ink-950">
            {t("notFoundTitle")}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-700">
            {projectQuery.error
              ? problemMessage(projectQuery.error, t("loadError"))
              : t("loadError")}
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              onClick={() => void projectQuery.refetch()}
            >
              {t("retry")}
            </button>
            <Link
              href="/projects"
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {t("myProjects")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!bookDocument) return <EditorLoading label={t("preparing")} />;
  if (isPhone) {
    return (
      <>
        <EditorMobile project={projectQuery.data} />
        <EditorSizeChangeDialog
          project={projectQuery.data}
          open={sizeDialogOpen}
          onOpenChange={setSizeDialogOpen}
          flushSave={flushSave}
          getBaseRevision={() => baseRevisionRef.current}
          onApplied={handleSizeApplied}
        />
        <EditorSizeChangeNotice />
      </>
    );
  }

  return (
    <>
      <div
        data-editor
        className="fixed inset-0 z-[100] grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] bg-surface-warm text-ink-950"
      >
        <a
          href="#editor-canvas-host"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[110] focus:rounded-md focus:bg-surface-raised focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lift"
        >
          Skip to canvas
        </a>
        <EditorTopBar project={projectQuery.data} />
        {orderLocked ? (
          <div
            role="status"
            className="border-amber-300 bg-amber-50 text-amber-950 flex flex-wrap items-center justify-center gap-3 border-b px-4 py-2 text-center text-xs font-medium"
          >
            <span>{t("orderedBanner")}</span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void duplicate()}
              disabled={duplicating}
            >
              {duplicating ? t("duplicating") : t("duplicateProject")}
            </Button>
            {projectQuery.data?.orderCode ? (
              <Link href={`/orders/${projectQuery.data.orderCode}`} className="underline">
                {t("viewOrder")}
              </Link>
            ) : null}
            {duplicateError ? (
              <span role="alert" className="text-danger">
                {duplicateError}
              </span>
            ) : null}
          </div>
        ) : projectQuery.data.staffLocked ||
          projectQuery.data.staffMode ||
          projectQuery.data.lastStaffEdit ? (
          <div
            role="status"
            className="border-amber-200 bg-amber-50 text-amber-950 border-b px-4 py-2 text-center text-xs font-medium"
          >
            {projectQuery.data.staffLocked
              ? t("lockedNotice")
              : projectQuery.data.staffMode
                ? t("designerModeNotice")
                : t("staffEditNotice", {
                    date: new Date(projectQuery.data.lastStaffEdit?.at ?? "").toLocaleDateString(),
                  })}
          </div>
        ) : null}
        <div
          className={`grid min-h-0 min-w-0 grid-cols-[auto_minmax(0,1fr)] ${orderLocked ? "pointer-events-none opacity-60" : ""}`}
        >
          <EditorLeftRail project={projectQuery.data} />
          <main
            id="editor-canvas-host"
            aria-disabled={orderLocked}
            className="relative min-h-0 min-w-0 overflow-hidden bg-[radial-gradient(circle_at_50%_0%,#fffaf4_0%,#f4ede3_45%,#e9ddce_100%)]"
            tabIndex={-1}
          >
            <EditorTools />
            <EditorCanvas project={projectQuery.data} />
            <EditorInspector />
            {notice ? (
              <div
                role="alert"
                className="absolute left-1/2 top-3 z-30 max-w-md -translate-x-1/2 rounded-lg border border-danger/30 bg-surface-raised px-4 py-2 text-center text-xs font-medium text-danger shadow-lift"
                aria-live="assertive"
              >
                {notice}
              </div>
            ) : null}
          </main>
        </div>
        <div className={orderLocked ? "pointer-events-none opacity-60" : ""}>
          <EditorBottomBar project={projectQuery.data} />
        </div>
        <EditorShortcuts open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
        <EditorTour enabled={Boolean(bookDocument)} />
        <p className="sr-only" aria-live="polite">
          {saveStatus === "saved"
            ? t("saved")
            : saveStatus === "saving"
              ? t("saving")
              : t("unsaved")}
        </p>

        <Dialog open={Boolean(conflict)} onOpenChange={(open) => !open && setConflict(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("conflictTitle")}</DialogTitle>
              <DialogDescription>{t("conflictBody")}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={!conflict?.remote}
                onClick={() => {
                  if (!conflict?.remote) return;
                  baseRevisionRef.current = conflict.remote.revision;
                  needsSaveRef.current = false;
                  serverProductConfigRef.current = {
                    size: conflict.remote.document.product.size,
                    binding: conflict.remote.document.product.binding,
                    cover: conflict.remote.document.product.coverType,
                    pageCount: conflict.remote.document.product.pageCount,
                  };
                  useEditorStore.getState().replaceDocumentFromServer(conflict.remote.document);
                  writeLocalSnapshot(projectId, conflict.remote.document, false);
                  setConflict(null);
                  setSaveStatus("saved");
                }}
              >
                {t("reloadRemote")}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  if (!conflict) return;
                  baseRevisionRef.current = conflict.currentRevision;
                  needsSaveRef.current = true;
                  setConflict(null);
                  void flushSave(true);
                }}
              >
                {t("keepMine")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      <EditorSizeChangeDialog
        project={projectQuery.data}
        open={sizeDialogOpen}
        onOpenChange={setSizeDialogOpen}
        flushSave={flushSave}
        getBaseRevision={() => baseRevisionRef.current}
        onApplied={handleSizeApplied}
      />
      <EditorSizeChangeNotice />
    </>
  );
}
