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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useCopy } from "@/components/client-copy";
import {
  ProductionCompareDialog,
  ProductionRevisionsDialog,
} from "@/components/admin/orders/production-editor-dialogs";
import { ProductionEditorTopBar } from "@/components/admin/orders/production-editor-top-bar";
import { duplicateProject } from "@/lib/order-client";
import {
  loadProductionCopyData,
  productionDocument,
  productionProject,
  ProductionCopyConflictError,
  saveProductionCopy,
} from "@/lib/production-copy-client";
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
import { EditorRuntimeProvider, type EditorRuntime } from "./editor-runtime";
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

export function EditorWorkspace(
  props:
    | { projectId: string; productionOrderId?: undefined }
    | { productionOrderId: string; projectId?: undefined },
) {
  const t = useCopy("editor");
  const productionOrderId = props.productionOrderId ?? null;
  const productionMode = productionOrderId !== null;
  const projectId = props.projectId ?? "";
  const workspaceKey = productionMode ? `production-copy:${productionOrderId}` : projectId;
  const tRef = useRef(t);
  const initialized = useRef<string | null>(null);
  const needsSaveRef = useRef(false);
  const baseRevisionRef = useRef(0);
  const savingRef = useRef(false);
  const savePromiseRef = useRef<Promise<boolean> | null>(null);
  const serverProductConfigRef = useRef<ProductConfig | null>(null);
  const isPhone = useMediaQuery("(max-width: 767px)");
  const [shortcutsOpen, setShortcutsOpen] = useShortcutHelp();
  const [customerVersionOpen, setCustomerVersionOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  useEditorPanShortcuts();
  const bookDocument = useEditorStore((state) => state.document);
  const editorMounted = Boolean(bookDocument);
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
    queryKey: ["project", projectId || "none", "editor"],
    queryFn: () => fetchProject(projectId),
    enabled: !productionMode,
    retry: 1,
    refetchOnWindowFocus: true,
    refetchInterval: 4 * 60 * 1000,
  });

  const productionQuery = useQuery({
    queryKey: ["production-copy", productionOrderId],
    queryFn: () => loadProductionCopyData(productionOrderId!),
    enabled: productionMode,
    retry: 1,
    refetchOnWindowFocus: true,
    refetchInterval: 4 * 60 * 1000,
  });

  const productionData = productionQuery.data ?? null;
  const productionProjectData = useMemo(
    () =>
      productionMode && productionData?.productionCopy ? productionProject(productionData) : null,
    [productionData, productionMode],
  );
  const project = productionMode ? productionProjectData : (projectQuery.data ?? null);

  const [duplicating, setDuplicating] = useState(false);
  const [duplicateError, setDuplicateError] = useState<string | null>(null);
  const orderLocked = !productionMode && Boolean(projectQuery.data?.orderLocked);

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
    enabled: !productionMode,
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
    if (productionMode) {
      if (productionQuery.isLoading) return;
      const production = productionQuery.data;
      const server = production ? productionDocument(production) : null;
      if (!production || !server) return;
      if (initialized.current === workspaceKey) return;
      initialized.current = workspaceKey;
      baseRevisionRef.current = server.revision;
      needsSaveRef.current = false;
      const product = server.document.product;
      serverProductConfigRef.current = {
        size: product.size,
        binding: product.binding,
        cover: product.coverType,
        pageCount: product.pageCount,
      };
      useEditorStore
        .getState()
        .initialize(workspaceKey, server.document, `Production copy · ${production.orderCode}`);
      setSaveStatus("saved");
      return;
    }
    if (!projectQuery.data || documentQuery.isLoading) return;
    if (initialized.current === workspaceKey) return;
    initialized.current = workspaceKey;
    const projectData = projectQuery.data;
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

      const readyPhotos = projectData.photos
        .filter((photo) => photo.state === "ready" || photo.state === "warning")
        .map((photo) => ({
          id: photo.id,
          width: photo.width,
          height: photo.height,
          createdAt: photo.createdAt,
          capturedAt: photo.capturedAt,
          blurScore: photo.blurScore,
          warnings: photo.warnings,
          ...(photo.dpi[projectData.productConfig?.size ?? "20x20"]?.dpi
            ? { dpi: photo.dpi[projectData.productConfig?.size ?? "20x20"]!.dpi }
            : {}),
        }));
      if (
        !local &&
        projectData.autoFill &&
        templateNeedsAutofill(chosen) &&
        readyPhotos.length > 0
      ) {
        try {
          chosen = fillTemplateDocument(chosen, {
            projectId,
            title: projectData.title,
            config: projectData.productConfig ?? fallbackConfig,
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
      chosen = starterDocument(projectData, projectId);
      pending = true;
    }

    baseRevisionRef.current = baseRevision;
    needsSaveRef.current = pending;
    serverProductConfigRef.current = projectData.productConfig ?? fallbackConfig;
    useEditorStore.getState().initialize(workspaceKey, chosen, projectData.title);
    writeLocalSnapshot(projectId, chosen, pending);
    if (!pending) setSaveStatus("saved");
    else setSaveStatus(navigator.onLine ? "unsaved" : "offline");
  }, [
    documentQuery.data,
    documentQuery.isLoading,
    printSettingsQuery.isPending,
    productionMode,
    productionQuery.data,
    productionQuery.isLoading,
    projectId,
    projectQuery.data,
    setSaveStatus,
    workspaceKey,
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
        if (!state.document || state.projectId !== workspaceKey) return true;
        if (!force && !needsSaveRef.current && !state.history?.isDirty) return true;
        if (!navigator.onLine) {
          needsSaveRef.current = true;
          if (!productionMode) writeLocalSnapshot(projectId, state.document, true);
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
          if (productionMode && productionOrderId) {
            const saved = await saveProductionCopy({
              orderId: productionOrderId,
              document: snapshot,
              revision: baseRevisionRef.current,
              note: "Edited in production canvas",
            });
            baseRevisionRef.current = saved.revision;
            needsSaveRef.current = false;
            const current = useEditorStore.getState();
            if (current.document === snapshot) {
              current.markSavedDocument(saved.document);
              setSaveStatus("saved");
            } else {
              // Edits landed while the request was in flight. Keep them, record the
              // newly saved document as the base, and queue the next save.
              current.markSavedBase(saved.document);
              needsSaveRef.current = true;
              setSaveStatus(navigator.onLine ? "unsaved" : "offline");
              if (navigator.onLine) current.requestSave();
            }
            void queryClient.invalidateQueries({
              queryKey: ["production-copy", productionOrderId],
            });
            savedOk = true;
          } else if (sizeChangedFromServer && serverConfig) {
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
          if (
            cause instanceof DocumentConflictError ||
            cause instanceof SizeChangeConflictError ||
            cause instanceof ProductionCopyConflictError
          ) {
            setConflict({ remote: cause.remote, currentRevision: cause.currentRevision });
            setSaveStatus("error", tRef.current("conflictMessage"));
          } else {
            needsSaveRef.current = true;
            if (!productionMode) {
              writeLocalSnapshot(projectId, useEditorStore.getState().document ?? snapshot, true);
            }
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
    [productionMode, productionOrderId, projectId, queryClient, setSaveStatus, workspaceKey],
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
    if (!productionMode) writeLocalSnapshot(projectId, bookDocument, true);
    setSaveStatus(navigator.onLine ? "unsaved" : "offline");
    if (!navigator.onLine) return;
    const timer = window.setTimeout(() => void flushSave(), 800);
    return () => window.clearTimeout(timer);
  }, [bookDocument, flushSave, productionMode, projectId, setSaveStatus, workspaceKey]);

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
      if (state.document && !productionMode) {
        writeLocalSnapshot(projectId, state.document, needsSaveRef.current);
      }
    }
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [flushSave, productionMode, projectId, setSaveStatus]);

  useEffect(() => {
    const previousOverflow = window.document.body.style.overflow;
    const inerted: Array<{ element: HTMLElement; had: boolean }> = [];
    const markInert = (element: HTMLElement) => {
      if (inerted.some((entry) => entry.element === element)) return;
      inerted.push({ element, had: element.hasAttribute("inert") });
      element.setAttribute("inert", "");
    };
    window.document.body.style.overflow = "hidden";
    window.document.querySelectorAll<HTMLElement>("header, footer").forEach((element) => {
      if (element.closest("[data-editor]")) return;
      markInert(element);
    });
    // The production editor opens inside the admin shell. Inert every sibling branch outside
    // the editor so keyboard and screen-reader focus cannot reach the obscured admin page.
    let node: HTMLElement | null = window.document.querySelector<HTMLElement>("[data-editor]");
    while (node && node !== window.document.body) {
      const parent = node.parentElement;
      if (!parent) break;
      for (const sibling of Array.from(parent.children)) {
        if (!(sibling instanceof HTMLElement) || sibling === node) continue;
        if (["SCRIPT", "STYLE", "LINK", "TEMPLATE"].includes(sibling.tagName)) continue;
        markInert(sibling);
      }
      node = parent;
    }
    return () => {
      window.document.body.style.overflow = previousOverflow;
      for (const entry of inerted) {
        if (!entry.had) entry.element.removeAttribute("inert");
      }
    };
  }, [editorMounted]);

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

  const projectLoading = productionMode ? productionQuery.isLoading : projectQuery.isLoading;

  if (projectLoading) return <EditorLoading label={t("preparing")} />;

  const loadError = productionMode ? productionQuery.error : projectQuery.error;

  if (loadError || !project) {
    const failureMessage = productionMode
      ? loadError instanceof Error
        ? loadError.message
        : !productionData?.productionCopy
          ? "No active production copy was found. Return to the order to create one."
          : t("loadError")
      : loadError
        ? problemMessage(loadError, t("loadError"))
        : t("loadError");
    const backHref = productionMode ? `/admin/orders/${productionOrderId ?? ""}` : "/projects";
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-surface-warm px-5">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface-raised p-7 text-center shadow-book">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Luma</p>
          <h1 className="mt-3 font-serif text-2xl font-semibold text-ink-950">
            {t("notFoundTitle")}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-700">{failureMessage}</p>
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              onClick={() =>
                void (productionMode ? productionQuery.refetch() : projectQuery.refetch())
              }
            >
              {t("retry")}
            </button>
            <Link
              href={backHref}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-line px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {productionMode ? "Back to order" : t("myProjects")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!bookDocument) return <EditorLoading label={t("preparing")} />;

  const runtime: EditorRuntime = productionMode
    ? {
        mode: "production",
        backHref: `/admin/orders/${productionOrderId}`,
        onOpenRevisions: () => setRevisionsOpen(true),
        onOpenCustomerVersion: () => setCustomerVersionOpen(true),
      }
    : { mode: "project" };

  const conflictDialog = (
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
              if (!productionMode) writeLocalSnapshot(projectId, conflict.remote.document, false);
              if (productionMode && productionOrderId) {
                void queryClient.invalidateQueries({
                  queryKey: ["production-copy", productionOrderId],
                });
              }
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
  );

  const productionDialogs =
    productionMode && productionOrderId ? (
      <>
        <ProductionCompareDialog
          orderId={productionOrderId}
          open={customerVersionOpen}
          onOpenChange={setCustomerVersionOpen}
        />
        <ProductionRevisionsDialog
          orderId={productionOrderId}
          open={revisionsOpen}
          onOpenChange={setRevisionsOpen}
        />
      </>
    ) : null;

  if (isPhone) {
    return (
      <EditorRuntimeProvider value={runtime}>
        <EditorMobile project={project} />
        {!productionMode ? (
          <>
            <EditorSizeChangeDialog
              project={project}
              open={sizeDialogOpen}
              onOpenChange={setSizeDialogOpen}
              flushSave={flushSave}
              getBaseRevision={() => baseRevisionRef.current}
              onApplied={handleSizeApplied}
            />
            <EditorSizeChangeNotice />
          </>
        ) : null}
        {conflictDialog}
        {productionDialogs}
      </EditorRuntimeProvider>
    );
  }

  return (
    <EditorRuntimeProvider value={runtime}>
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
        {productionMode && productionOrderId && productionData ? (
          <ProductionEditorTopBar
            project={project}
            orderId={productionOrderId}
            orderCode={productionData.orderCode}
            projectTitle={productionData.projectTitle}
            onOpenRevisions={() => setRevisionsOpen(true)}
            onOpenCustomerVersion={() => setCustomerVersionOpen(true)}
          />
        ) : (
          <EditorTopBar project={project} />
        )}
        {!productionMode && orderLocked ? (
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
            {project.orderCode ? (
              <Link href={`/orders/${project.orderCode}`} className="underline">
                {t("viewOrder")}
              </Link>
            ) : null}
            {duplicateError ? (
              <span role="alert" className="text-danger">
                {duplicateError}
              </span>
            ) : null}
          </div>
        ) : !productionMode &&
          (project.staffLocked || project.staffMode || project.lastStaffEdit) ? (
          <div
            role="status"
            className="border-amber-200 bg-amber-50 text-amber-950 border-b px-4 py-2 text-center text-xs font-medium"
          >
            {project.staffLocked
              ? t("lockedNotice")
              : project.staffMode
                ? t("designerModeNotice")
                : t("staffEditNotice", {
                    date: new Date(project.lastStaffEdit?.at ?? "").toLocaleDateString(),
                  })}
          </div>
        ) : null}
        <div
          className={`grid min-h-0 min-w-0 grid-cols-[auto_minmax(0,1fr)] ${orderLocked ? "pointer-events-none opacity-60" : ""}`}
        >
          <EditorLeftRail project={project} />
          <main
            id="editor-canvas-host"
            aria-disabled={orderLocked}
            className="relative min-h-0 min-w-0 overflow-hidden bg-[radial-gradient(circle_at_50%_0%,#fffaf4_0%,#f4ede3_45%,#e9ddce_100%)]"
            tabIndex={-1}
          >
            <EditorTools />
            <EditorCanvas project={project} />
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
          <EditorBottomBar project={project} />
        </div>
        <EditorShortcuts open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
        <EditorTour enabled={!productionMode && Boolean(bookDocument)} />
        <p className="sr-only" aria-live="polite">
          {saveStatus === "saved"
            ? t("saved")
            : saveStatus === "saving"
              ? t("saving")
              : t("unsaved")}
        </p>
      </div>
      {conflictDialog}
      {!productionMode ? (
        <>
          <EditorSizeChangeDialog
            project={project}
            open={sizeDialogOpen}
            onOpenChange={setSizeDialogOpen}
            flushSave={flushSave}
            getBaseRevision={() => baseRevisionRef.current}
            onApplied={handleSizeApplied}
          />
          <EditorSizeChangeNotice />
        </>
      ) : null}
      {productionDialogs}
    </EditorRuntimeProvider>
  );
}
