"use client";

import { useQuery } from "@tanstack/react-query";
import {
  assertDocumentSize,
  createStarterDocument,
  migrateDocument,
  type PhotoBookDocument,
} from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { useCopy } from "@/components/client-copy";
import { fetchProject, problemMessage } from "@/lib/project-client";

import { EditorBottomBar } from "./editor-bottom-bar";
import { EditorCanvas } from "./editor-canvas";
import { CheckCircleIcon, SaveIcon } from "./editor-icons";
import { EditorLeftRail } from "./editor-left-rail";
import { EditorLoading } from "./editor-loading";
import { useEditorStore } from "./editor-store";
import { EditorTools } from "./editor-tools";
import { EditorTopBar } from "./editor-top-bar";
import { PhoneEditorNotice } from "./phone-editor-notice";
import { useMediaQuery } from "./use-media-query";

const fallbackConfig: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

function localKey(projectId: string): string {
  return `luma:editor:${projectId}`;
}

function readLocalDocument(projectId: string): PhotoBookDocument | null {
  try {
    const raw = window.localStorage.getItem(localKey(projectId));
    if (!raw) return null;
    const document = migrateDocument(JSON.parse(raw) as unknown);
    return document.projectId === projectId ? document : null;
  } catch {
    return null;
  }
}

export function EditorWorkspace({ projectId }: { projectId: string }) {
  const t = useCopy("editor");
  const initialized = useRef<string | null>(null);
  const isPhone = useMediaQuery("(max-width: 767px)");
  const bookDocument = useEditorStore((state) => state.document);
  const saveStatus = useEditorStore((state) => state.saveStatus);
  const saveMessage = useEditorStore((state) => state.saveMessage);
  const notice = useEditorStore((state) => state.notice);
  const setSaveStatus = useEditorStore((state) => state.setSaveStatus);

  const query = useQuery({
    queryKey: ["project", projectId, "editor"],
    queryFn: () => fetchProject(projectId),
    retry: 1,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!query.data || initialized.current === projectId) return;
    initialized.current = projectId;
    const project = query.data;
    let document = readLocalDocument(projectId);
    if (!document) {
      const photos = project.photos
        .filter((photo) => photo.state === "ready" || photo.state === "warning")
        .map((photo) => ({
          id: photo.id,
          width: photo.width ?? 1600,
          height: photo.height ?? 1200,
        }));
      try {
        document = createStarterDocument({
          projectId,
          title: project.title,
          config: project.productConfig ?? fallbackConfig,
          photos,
        });
      } catch {
        document = createStarterDocument({
          projectId,
          title: project.title,
          config: fallbackConfig,
          photos,
        });
      }
    }
    useEditorStore.getState().initialize(projectId, document);
  }, [projectId, query.data]);

  useEffect(() => {
    if (!bookDocument) return;
    setSaveStatus("saving");
    const timer = window.setTimeout(() => {
      try {
        assertDocumentSize(bookDocument);
        window.localStorage.setItem(localKey(projectId), JSON.stringify(bookDocument));
        setSaveStatus("saved");
      } catch (cause) {
        setSaveStatus(
          "error",
          cause instanceof Error ? cause.message : "Could not save this draft in this browser.",
        );
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [bookDocument, projectId, setSaveStatus]);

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
        if (key === "arrowleft") store.nudge(-step, 0);
        if (key === "arrowright") store.nudge(step, 0);
        if (key === "arrowup") store.nudge(0, -step);
        if (key === "arrowdown") store.nudge(0, step);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (query.isLoading) return <EditorLoading label={t("preparing")} />;

  if (query.isError || !query.data) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-surface-warm px-5">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface-raised p-7 text-center shadow-book">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Luma</p>
          <h1 className="mt-3 font-serif text-2xl font-semibold text-ink-950">
            {t("notFoundTitle")}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-700">
            {query.error ? problemMessage(query.error, t("loadError")) : t("loadError")}
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              onClick={() => void query.refetch()}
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
  if (isPhone) return <PhoneEditorNotice project={query.data} />;

  const saveLabel =
    saveStatus === "saving"
      ? t("savingLocally")
      : saveStatus === "unsaved"
        ? t("unsaved")
        : saveStatus === "error"
          ? (saveMessage ?? t("saveError"))
          : t("savedLocally");

  return (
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
      <EditorTopBar project={query.data} />
      <div className="grid min-h-0 min-w-0 grid-cols-[auto_minmax(0,1fr)]">
        <EditorLeftRail project={query.data} />
        <main
          id="editor-canvas-host"
          className="relative min-h-0 min-w-0 overflow-hidden bg-[radial-gradient(circle_at_50%_0%,#fffaf4_0%,#f4ede3_45%,#e9ddce_100%)]"
          tabIndex={-1}
        >
          <EditorTools />
          <EditorCanvas project={query.data} />
          <div className="pointer-events-none absolute right-3 top-3 z-10 hidden items-center gap-2 rounded-md border border-line bg-surface-raised/90 px-2.5 py-1.5 text-[11px] font-medium text-ink-700 shadow-soft backdrop-blur sm:flex">
            {saveStatus === "saved" ? (
              <CheckCircleIcon className="h-3.5 w-3.5 text-success" />
            ) : (
              <SaveIcon className="h-3.5 w-3.5 text-ink-500" />
            )}
            <span>{saveLabel}</span>
          </div>
          {notice ? (
            <div
              role="alert"
              className="absolute left-1/2 top-3 z-20 max-w-md -translate-x-1/2 rounded-lg border border-danger/30 bg-surface-raised px-4 py-2 text-center text-xs font-medium text-danger shadow-lift"
              aria-live="assertive"
            >
              {notice}
            </div>
          ) : null}
        </main>
      </div>
      <EditorBottomBar project={query.data} />
      <p className="sr-only" aria-live="polite">
        {saveLabel}
      </p>
    </div>
  );
}
