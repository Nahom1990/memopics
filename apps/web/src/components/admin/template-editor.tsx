"use client";

import {
  migrateDocument,
  validateTemplateDocument,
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

import { EditorBottomBar } from "@/components/editor/editor-bottom-bar";
import { EditorCanvas } from "@/components/editor/editor-canvas";
import { EditorInspector } from "@/components/editor/editor-inspector";
import {
  BackgroundsPanel,
  LayoutsPanel,
  StickersPanel,
  TemplatesPanel,
} from "@/components/editor/editor-panels";
import { EditorTools } from "@/components/editor/editor-tools";
import {
  LayoutIcon,
  PaletteIcon,
  StickerIcon,
  TemplateIcon,
} from "@/components/editor/editor-icons";
import { useEditorStore, type EditorPanel } from "@/components/editor/editor-store";
import { useMediaQuery } from "@/components/editor/use-media-query";
import type { ProjectDetail } from "@/lib/project-client";
import {
  publishAdminTemplate,
  rollbackAdminTemplate,
  saveAdminTemplateDraft,
  submitAdminTemplate,
  type AdminTemplateDetail,
  type AdminTemplateVersion,
} from "@/lib/admin-template-api";

const tabs: Array<{ id: EditorPanel; label: string; Icon: typeof LayoutIcon }> = [
  { id: "layouts", label: "Layouts", Icon: LayoutIcon },
  { id: "templates", label: "Themes", Icon: TemplateIcon },
  { id: "backgrounds", label: "Backgrounds", Icon: PaletteIcon },
  { id: "stickers", label: "Stickers", Icon: StickerIcon },
];

const fallbackConfig: ProductConfig = {
  size: "20x20",
  binding: "hardcover",
  cover: "softcover",
  pageCount: 24,
};

function initialDocument(template: AdminTemplateDetail): PhotoBookDocument | null {
  const source = template.draft?.document ?? template.published?.document;
  if (!source) return null;
  try {
    return migrateDocument(source);
  } catch {
    return null;
  }
}

function fakeProject(
  template: AdminTemplateDetail,
  document: PhotoBookDocument | null,
): ProjectDetail {
  const config = document
    ? {
        size: document.product.size,
        binding: document.product.binding,
        cover: document.product.coverType,
        pageCount: document.product.pageCount,
      }
    : fallbackConfig;
  return {
    id: `template-${template.id}`,
    title: template.name,
    status: "draft",
    template: {
      id: template.id,
      slug: template.slug,
      name: template.name,
      coverImageUrl: template.coverImageUrl,
    },
    productConfig: config,
    photoCount: 0,
    readyCount: 0,
    warningCount: 0,
    failedCount: 0,
    lastEditedAt: template.updatedAt,
    createdAt: template.updatedAt,
    thumbnailUrl: null,
    photos: [],
  } as ProjectDetail & { createdAt: string };
}

function SeverityBadge({ severity }: { severity: "critical" | "warning" | "info" }) {
  const classes =
    severity === "critical"
      ? "bg-red-100 text-red-900"
      : severity === "warning"
        ? "bg-amber-100 text-amber-900"
        : "bg-surface-muted text-ink-700";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${classes}`}>
      {severity}
    </span>
  );
}

export function TemplateEditor({
  template,
  role,
}: {
  template: AdminTemplateDetail;
  role: "designer" | "admin";
}) {
  const initialized = useRef(false);
  const saving = useRef(false);
  const isPhone = useMediaQuery("(max-width: 767px)");
  const document = useEditorStore((state) => state.document);
  const saveStatus = useEditorStore((state) => state.saveStatus);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const setSaveStatus = useEditorStore((state) => state.setSaveStatus);
  const panel = useEditorStore((state) => state.panel);
  const setPanel = useEditorStore((state) => state.setPanel);
  const [ready, setReady] = useState(false);
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [changeSummary, setChangeSummary] = useState("");
  const [acknowledge, setAcknowledge] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [versions, setVersions] = useState<AdminTemplateVersion[]>(template.versions);
  const [publishedVersion, setPublishedVersion] = useState<AdminTemplateVersion | null>(
    template.publishedVersion,
  );

  useEffect(() => {
    if (initialized.current) return;
    const initial = initialDocument(template);
    if (!initial) return;
    initialized.current = true;
    useEditorStore.getState().initialize(template.id, initial);
    useEditorStore.getState().setPanel("layouts");
    // The store is initialized once; this flips the local readiness gate.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(true);
  }, [template]);

  useEffect(() => {
    const root = globalThis.document.documentElement;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = "";
    };
  }, []);

  const saveNow = useCallback(
    async (force = false) => {
      const state = useEditorStore.getState();
      if (!state.document || saving.current) return;
      if (!force && state.saveStatus !== "unsaved") return;
      saving.current = true;
      setSaveStatus("saving");
      try {
        const saved = await saveAdminTemplateDraft(template.id, state.document);
        useEditorStore.getState().markSavedDocument(saved.document);
        setSaveStatus("saved");
        setMessage(`Draft v${saved.version} saved`);
        setVersions((current) =>
          current.some((entry) => entry.id === saved.id)
            ? current.map((entry) => (entry.id === saved.id ? saved : entry))
            : [saved, ...current],
        );
      } catch (cause) {
        setSaveStatus(
          "error",
          cause instanceof Error ? cause.message : "Could not save the template draft.",
        );
        setMessage(cause instanceof Error ? cause.message : "Could not save the template draft.");
      } finally {
        saving.current = false;
      }
    },
    [setSaveStatus, template.id],
  );

  useEffect(() => {
    if (!ready || saveStatus !== "unsaved") return;
    const timer = window.setTimeout(() => void saveNow(), 900);
    return () => window.clearTimeout(timer);
  }, [document, ready, saveNow, saveStatus]);

  const issues = useMemo(() => (document ? validateTemplateDocument(document) : []), [document]);
  const critical = issues.filter((issue) => issue.severity === "critical");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  const currentDraft = versions.find((entry) => entry.status === "draft") ?? null;
  const currentPublished =
    versions.find((entry) => entry.status === "published") ?? publishedVersion;

  const selected = useMemo(() => {
    if (!document || selectedIds.length !== 1) return null;
    return [document.cover, ...document.spreads]
      .flatMap((spread) => spread.elements)
      .find((element) => element.id === selectedIds[0]);
  }, [document, selectedIds]);

  const setSlot = useCallback(
    (slot: "photo" | "text" | null) => {
      if (!document || !selected) return;
      const count = [document.cover, ...document.spreads]
        .flatMap((spread) => spread.elements)
        .filter((element) => element.templateSlot === slot).length;
      useEditorStore.getState().execute({
        type: "set-template-slot",
        elementIds: [selected.id],
        slot,
        label: slot === null ? null : `${slot === "photo" ? "Photo" : "Text"} ${count + 1}`,
      });
    },
    [document, selected],
  );

  async function publish() {
    if (!document) return;
    setBusy(true);
    setPublishError(null);
    try {
      await saveNow(true);
      const summary = changeSummary.trim();
      const result = await publishAdminTemplate(template.id, {
        document: useEditorStore.getState().document ?? document,
        ...(summary ? { changeSummary: summary } : {}),
        acknowledgeWarnings: acknowledge,
      });
      setPublishedVersion(result.published);
      setVersions((current) => {
        const mapped = current.map((entry) => {
          if (entry.id === result.published.id) return result.published;
          return entry.status === "published" ? { ...entry, status: "archived" as const } : entry;
        });
        return mapped.some((entry) => entry.id === result.published.id)
          ? mapped
          : [result.published, ...mapped];
      });
      setPublishOpen(false);
      setMessage(`Published v${result.published.version}`);
      setSaveStatus("saved");
    } catch (cause) {
      setPublishError(cause instanceof Error ? cause.message : "Publishing failed.");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    setBusy(true);
    setPublishError(null);
    try {
      await saveNow(true);
      const summary = changeSummary.trim();
      await submitAdminTemplate(template.id, summary || undefined);
      setMessage("Submitted for admin review");
      setPublishOpen(false);
    } catch (cause) {
      setPublishError(cause instanceof Error ? cause.message : "Submission failed.");
    } finally {
      setBusy(false);
    }
  }

  async function rollback(version: number) {
    setBusy(true);
    setPublishError(null);
    try {
      const result = await rollbackAdminTemplate(template.id, version, `Roll back to v${version}`);
      setPublishedVersion(result.published);
      setMessage(`Rolled back and published v${result.published.version}`);
      setVersionsOpen(false);
      window.location.reload();
    } catch (cause) {
      setPublishError(cause instanceof Error ? cause.message : "Rollback failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!ready || !document) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-surface-warm px-5">
        <div className="max-w-md rounded-xl border border-line bg-surface-raised p-6 text-center">
          <h1 className="font-serif text-2xl font-semibold text-ink-950">
            This template has no editable draft
          </h1>
          <p className="mt-2 text-sm text-ink-700">
            Publish or restore a version first, then open the editor again.
          </p>
          <Link
            href="/admin/templates"
            className="mt-5 inline-flex min-h-11 items-center rounded-md bg-brand-700 px-4 text-sm font-semibold text-white"
          >
            Back to templates
          </Link>
        </div>
      </div>
    );
  }

  const project = fakeProject(template, document);

  if (isPhone) {
    return (
      <div className="fixed inset-0 z-[100] overflow-y-auto bg-surface-warm px-5 py-10">
        <div className="mx-auto max-w-md rounded-xl border border-line bg-surface-raised p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
            Template mode
          </p>
          <h1 className="mt-2 font-serif text-2xl font-semibold text-ink-950">{template.name}</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-700">
            Template editing needs a larger canvas. Open this page on a tablet or desktop to edit
            slots, locks and versions.
          </p>
          <Link
            href="/admin/templates"
            className="mt-5 inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium text-ink-900"
          >
            Back to templates
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div
      data-editor
      className="fixed inset-0 z-[100] grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] bg-surface-warm text-ink-950"
    >
      <header className="relative z-20 flex min-w-0 flex-wrap items-center gap-2 border-b border-line bg-surface-raised/95 px-3 py-2 shadow-soft backdrop-blur">
        <Link
          href="/admin/templates"
          className="inline-flex min-h-10 items-center rounded-md px-2 text-sm font-medium text-ink-800 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          ← Templates
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate font-serif text-base font-semibold text-ink-950">
            {template.name}
          </p>
          <p className="truncate text-[11px] text-ink-500">
            {template.slug} · draft v{currentDraft?.version ?? "new"} · published v
            {currentPublished?.version ?? "—"} · {role}
          </p>
        </div>
        <span
          role="status"
          aria-live="polite"
          className="rounded-full border border-line bg-surface-muted px-2.5 py-1 text-[11px] font-medium text-ink-700"
        >
          {saveStatus === "saving"
            ? "Saving…"
            : saveStatus === "unsaved"
              ? "Unsaved"
              : saveStatus === "error"
                ? "Save failed"
                : "Saved"}
        </span>
        <Button type="button" variant="secondary" size="sm" onClick={() => void saveNow(true)}>
          Save draft
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => setPreflightOpen(true)}>
          Preflight
        </Button>
        <Button type="button" size="sm" onClick={() => setPublishOpen(true)}>
          {role === "admin" ? "Publish" : "Submit for review"}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => setVersionsOpen(true)}>
          Versions
        </Button>
      </header>

      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-raised px-3 py-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
            Slot tools
          </span>
          <Button
            type="button"
            size="sm"
            variant={selected?.templateSlot === "photo" ? "primary" : "secondary"}
            disabled={selected?.type !== "photo-frame"}
            onClick={() => setSlot("photo")}
          >
            Mark photo slot
          </Button>
          <Button
            type="button"
            size="sm"
            variant={selected?.templateSlot === "text" ? "primary" : "secondary"}
            disabled={selected?.type !== "text"}
            onClick={() => setSlot("text")}
          >
            Mark text slot
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!selected?.templateSlot}
            onClick={() => setSlot(null)}
          >
            Clear slot
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!selected}
            onClick={() => useEditorStore.getState().toggleLockSelected()}
          >
            {selected?.locked ? "Unlock" : "Lock"}
          </Button>
          {selected?.templateSlot ? (
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-800">
              {selected.templateSlotLabel ?? selected.templateSlot}
            </span>
          ) : null}
          <span className="ml-auto text-[11px] text-ink-600" role="status" aria-live="polite">
            {selectedIds.length === 1 ? "1 element selected" : `${selectedIds.length} selected`} ·{" "}
            {issues.length} preflight note{issues.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="grid min-h-0 min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)]">
          <aside className="flex min-h-0 border-r border-line bg-surface-raised">
            <div
              role="tablist"
              aria-label="Template panels"
              aria-orientation="vertical"
              className="flex w-16 shrink-0 flex-col gap-1 border-r border-line bg-surface-muted/60 p-1.5 lg:w-20"
            >
              {tabs.map((tab) => {
                const Icon = tab.Icon;
                const active = panel === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`template-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls={`template-panel-${tab.id}`}
                    className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[10px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                      active
                        ? "bg-brand-700 text-white shadow-soft"
                        : "text-ink-600 hover:bg-surface-raised hover:text-ink-950"
                    }`}
                    onClick={() => setPanel(tab.id)}
                  >
                    <Icon className="h-5 w-5" />
                    <span className="hidden lg:block">{tab.label}</span>
                  </button>
                );
              })}
            </div>
            <section
              id={`template-panel-${panel}`}
              role="tabpanel"
              aria-labelledby={`template-tab-${panel}`}
              className="flex min-h-0 w-56 flex-col sm:w-64 lg:w-72"
            >
              {panel === "layouts" ? <LayoutsPanel project={project} /> : null}
              {panel === "templates" ? <TemplatesPanel /> : null}
              {panel === "backgrounds" ? <BackgroundsPanel /> : null}
              {panel === "stickers" ? <StickersPanel /> : null}
            </section>
          </aside>

          <main
            id="editor-canvas-host"
            className="relative min-h-0 min-w-0 overflow-hidden bg-[radial-gradient(circle_at_50%_0%,#fffaf4_0%,#f4ede3_45%,#e9ddce_100%)]"
            tabIndex={-1}
          >
            <EditorTools />
            <EditorCanvas project={project} />
            <EditorInspector />
            {message ? (
              <div
                role="status"
                className="absolute left-1/2 top-3 z-30 max-w-lg -translate-x-1/2 rounded-lg border border-line bg-surface-raised px-4 py-2 text-center text-xs font-medium text-ink-800 shadow-lift"
              >
                {message}
                <button
                  type="button"
                  className="ml-2 font-semibold underline"
                  onClick={() => setMessage(null)}
                >
                  Dismiss
                </button>
              </div>
            ) : null}
          </main>
        </div>
      </div>

      <EditorBottomBar project={project} />

      <Dialog open={preflightOpen} onOpenChange={setPreflightOpen}>
        <DialogContent className="max-h-[86vh] w-[min(94vw,720px)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Template preflight</DialogTitle>
            <DialogDescription>
              Photo slots need a clear, repeatable source. Warnings can be acknowledged; critical
              findings block publishing.
            </DialogDescription>
          </DialogHeader>
          {issues.length === 0 ? (
            <p className="rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900">
              No template issues found.
            </p>
          ) : (
            <ul className="space-y-2">
              {issues.map((issue) => (
                <li
                  key={`${issue.code}-${issue.elementId ?? issue.spreadId ?? "global"}`}
                  className="rounded-lg border border-line bg-surface-raised p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={issue.severity} />
                    <code className="text-[11px] text-ink-500">{issue.code}</code>
                  </div>
                  <p className="mt-1 font-medium text-ink-950">{issue.message}</p>
                  <p className="mt-1 text-xs text-ink-600">{issue.remedy}</p>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setPreflightOpen(false)}>
              Close
            </Button>
            <Button
              type="button"
              disabled={critical.length > 0}
              onClick={() => {
                setPreflightOpen(false);
                setPublishOpen(true);
              }}
            >
              Continue to publish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent className="max-h-[86vh] w-[min(94vw,620px)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {role === "admin" ? "Publish this template" : "Submit for review"}
            </DialogTitle>
            <DialogDescription>
              {role === "admin"
                ? "Publishing creates an immutable version. Existing customer books keep the version they started from."
                : "An admin will review the preflight and publish an immutable version."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-lg border border-line bg-surface-muted p-3 text-sm">
              <p>
                <strong>{critical.length}</strong> critical · <strong>{warnings.length}</strong>{" "}
                warning{issues.length === 1 ? "" : "s"}
              </p>
              <ul className="mt-2 space-y-1 text-xs text-ink-700">
                {issues.map((issue) => (
                  <li key={`${issue.code}-${issue.elementId ?? issue.spreadId ?? "global"}`}>
                    [{issue.severity}] {issue.message}
                  </li>
                ))}
              </ul>
            </div>
            <label className="block text-sm font-medium text-ink-800">
              Change summary
              <textarea
                value={changeSummary}
                onChange={(event) => setChangeSummary(event.target.value)}
                rows={3}
                maxLength={500}
                className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm"
              />
            </label>
            {warnings.length > 0 ? (
              <label className="border-amber-200 bg-amber-50 text-amber-950 flex items-start gap-2 rounded-lg border p-3 text-sm">
                <input
                  type="checkbox"
                  checked={acknowledge}
                  onChange={(event) => setAcknowledge(event.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                I have reviewed the warnings and want to publish anyway.
              </label>
            ) : null}
            {publishError ? (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
              >
                {publishError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setPublishOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={busy || critical.length > 0 || (warnings.length > 0 && !acknowledge)}
              onClick={() => void (role === "admin" ? publish() : submit())}
            >
              {busy
                ? "Working…"
                : role === "admin"
                  ? "Publish immutable version"
                  : "Submit for review"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={versionsOpen} onOpenChange={setVersionsOpen}>
        <DialogContent className="max-h-[82vh] w-[min(94vw,640px)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Versions</DialogTitle>
            <DialogDescription>
              Published versions are immutable. Rollback publishes a new version copied from the
              selected one.
            </DialogDescription>
          </DialogHeader>
          {publishError ? (
            <p
              role="alert"
              className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
            >
              {publishError}
            </p>
          ) : null}
          <ul className="space-y-2">
            {versions.map((version) => (
              <li
                key={version.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface-raised p-3"
              >
                <div>
                  <p className="text-sm font-semibold text-ink-950">
                    v{version.version} · {version.status}
                  </p>
                  <p className="text-xs text-ink-600">
                    {version.changeSummary ?? "No summary"} ·{" "}
                    {new Date(version.updatedAt).toLocaleString("en-ET")}
                  </p>
                </div>
                {role === "admin" && version.status !== "draft" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void rollback(version.version)}
                  >
                    Roll back to this version
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setVersionsOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
