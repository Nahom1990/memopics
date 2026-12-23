"use client";

import {
  createId,
  migrateDocument,
  validateTemplateDocument,
  type DocumentElement,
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
import dynamic from "next/dynamic";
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
import {
  EditorHistoryControls,
  useHistoryShortcuts,
} from "@/components/editor/editor-history-controls";
import { EditorTools } from "@/components/editor/editor-tools";
import { useEditorPanShortcuts } from "@/components/editor/editor-pan-shortcuts";
import {
  ImagesIcon,
  LayoutIcon,
  PaletteIcon,
  StickerIcon,
  TemplateIcon,
} from "@/components/editor/editor-icons";
import { useEditorStore, type EditorPanel } from "@/components/editor/editor-store";
import { useMediaQuery } from "@/components/editor/use-media-query";
import type { ProjectDetail } from "@/lib/project-client";
import {
  previewAdminTemplate,
  publishAdminTemplate,
  rollbackAdminTemplate,
  saveAdminTemplateDraft,
  submitAdminTemplate,
  updateAdminTemplate,
  type AdminTemplateDetail,
  type AdminTemplateVariants,
  type AdminTemplateVersion,
  type AdminTemplateVersionDocument,
  type TemplateAsset,
} from "@/lib/admin-template-api";
import { TemplateSamplePanel } from "./template-sample-panel";
import { TemplateVariantTools } from "./template-variant-tools";

const BookViewer = dynamic(
  () => import("@/components/book-viewer/book-viewer").then((module) => module.BookViewer),
  { ssr: false },
);

const tabs: Array<{ id: EditorPanel; label: string; Icon: typeof LayoutIcon }> = [
  { id: "images", label: "Images", Icon: ImagesIcon },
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

function initialBaseDocument(template: AdminTemplateDetail): PhotoBookDocument | null {
  const source = template.draft?.document ?? template.published?.document;
  if (!source) return null;
  try {
    return migrateDocument(source);
  } catch {
    return null;
  }
}

function initialVariants(template: AdminTemplateDetail): AdminTemplateVariants {
  const source = template.draft?.variants ?? template.published?.variants ?? {};
  const result: AdminTemplateVariants = {};
  for (const [key, variant] of Object.entries(source)) {
    try {
      result[key] = {
        ...variant,
        document: migrateDocument(variant.document),
        pages: { ...variant.pages },
      };
    } catch {
      // A corrupt variant is ignored and can be regenerated.
    }
  }
  return result;
}

function fakeProject(
  template: AdminTemplateDetail,
  document: PhotoBookDocument | null,
  assets: TemplateAsset[],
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
    autoFill: false,
    ownerEmail: null,
    staffLocked: false,
    staffMode: false,
    lastStaffEdit: null,
    activity: [],
    photos: assets
      .filter(
        (asset) =>
          asset.kind === "sample_photo" && asset.processingState !== "failed" && asset.isActive,
      )
      .map((asset) => ({
        id: asset.id,
        state: asset.processingState === "ready" ? ("ready" as const) : ("processing" as const),
        filename: asset.originalFilename ?? asset.name,
        width: asset.widthPx,
        height: asset.heightPx,
        warnings: [],
        failureReason: asset.failureReason,
        thumbUrl: asset.thumbUrl || null,
        previewUrl: asset.previewUrl || null,
        createdAt: asset.createdAt,
        capturedAt: null,
        blurScore: null,
        dpi: Object.fromEntries(
          Object.entries(asset.dpi).flatMap(([key, value]) => {
            const dpi =
              typeof value === "number"
                ? value
                : value && typeof value === "object" && "dpi" in value
                  ? Number((value as { dpi?: unknown }).dpi)
                  : NaN;
            return Number.isFinite(dpi) && dpi > 0 ? [[key, { dpi, status: "ok" }] as const] : [];
          }),
        ),
        templateAssetId: asset.id,
      })),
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
  assets,
}: {
  template: AdminTemplateDetail;
  role: "designer" | "admin";
  assets: TemplateAsset[];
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
  const [libraryAssets, setLibraryAssets] = useState(assets);
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [changeSummary, setChangeSummary] = useState("");
  const [acknowledge, setAcknowledge] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [slotOpen, setSlotOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  useHistoryShortcuts();
  useEditorPanShortcuts();
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [savedLayouts, setSavedLayouts] = useState<
    Array<{ name: string; elements: DocumentElement[] }>
  >([]);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [previewTestOpen, setPreviewTestOpen] = useState(false);
  const [previewTest, setPreviewTest] = useState<Awaited<
    ReturnType<typeof previewAdminTemplate>
  > | null>(null);
  const [previewPhotoCount, setPreviewPhotoCount] = useState<12 | 20 | 40 | 100>(20);
  const [previewOrientation, setPreviewOrientation] = useState<"mixed" | "portrait" | "landscape">(
    "mixed",
  );
  const view = useEditorStore((state) => state.view);
  const templatePreviewPhotos = useMemo(
    () =>
      Object.fromEntries(
        libraryAssets
          .filter(
            (asset) =>
              asset.kind === "sample_photo" && asset.isActive && asset.processingState !== "failed",
          )
          .map((asset) => [
            asset.id,
            asset.previewUrl || asset.cardUrl || asset.thumbUrl || asset.url || null,
          ]),
      ),
    [libraryAssets],
  );
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem("luma-template-layouts");
        setSavedLayouts(
          raw ? (JSON.parse(raw) as Array<{ name: string; elements: DocumentElement[] }>) : [],
        );
      } catch {
        setSavedLayouts([]);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const [versions, setVersions] = useState<AdminTemplateVersion[]>(template.versions);
  const [publishedVersion, setPublishedVersion] = useState<AdminTemplateVersion | null>(
    template.publishedVersion,
  );
  const baseDocRef = useRef<PhotoBookDocument | null>(null);
  const variantsRef = useRef<AdminTemplateVariants>({});
  const [baseDocumentView, setBaseDocumentView] = useState<PhotoBookDocument | null>(
    () => initialBaseDocument(template) ?? initialDocument(template),
  );
  const [variantMap, setVariantMap] = useState<AdminTemplateVariants>({});
  const [baseSizeId, setBaseSizeId] = useState("20x20");
  const [activeSize, setActiveSize] = useState("20x20");
  const activeSizeRef = useRef("20x20");
  const baseSizeIdRef = useRef("20x20");
  const [offerAutoAdaptedSizes, setOfferAutoAdaptedSizes] = useState(
    template.offerAutoAdaptedSizes ?? false,
  );

  useEffect(() => {
    if (initialized.current) return;
    const initial = initialDocument(template);
    if (!initial) return;
    const base = initialBaseDocument(template) ?? initial;
    const variants = initialVariants(template);
    const sourceVersion = template.draft ?? template.published;
    const initialBaseSize =
      sourceVersion?.baseSizeId ??
      base.product.size ??
      template.draft?.document.product.size ??
      "20x20";
    initialized.current = true;
    baseDocRef.current = base;
    variantsRef.current = variants;
    activeSizeRef.current = initialBaseSize;
    baseSizeIdRef.current = initialBaseSize;
    useEditorStore.getState().initialize(template.id, initial, template.name);
    useEditorStore.getState().setPanel("layouts");
    // The store is initialized once; this flips the local readiness gate.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVariantMap(variants);
    setBaseSizeId(initialBaseSize);
    setActiveSize(initialBaseSize);
    setOfferAutoAdaptedSizes(template.offerAutoAdaptedSizes ?? false);
    setReady(true);
  }, [template]);

  function captureActiveDocument(): void {
    const current = useEditorStore.getState().document;
    if (!current) return;
    if (activeSizeRef.current === baseSizeIdRef.current) {
      baseDocRef.current = current;
      setBaseDocumentView(current);
    } else {
      const existing = variantsRef.current[activeSizeRef.current];
      if (existing) {
        variantsRef.current = {
          ...variantsRef.current,
          [activeSizeRef.current]: { ...existing, document: current },
        };
      }
    }
  }

  function applyServerDraft(
    draft: AdminTemplateVersionDocument,
    options: { applySize?: string } = {},
  ): void {
    baseDocRef.current = draft.document;
    setBaseDocumentView(draft.document);
    const nextVariants = initialVariants({
      ...template,
      draft,
    });
    variantsRef.current = nextVariants;
    setVariantMap(nextVariants);
    if (options.applySize && options.applySize !== baseSizeIdRef.current) {
      const variant = nextVariants[options.applySize];
      if (variant && activeSizeRef.current === options.applySize) {
        useEditorStore.getState().replaceDocumentFromServer(variant.document);
        setSaveStatus("saved");
      }
    }
  }

  useEffect(() => {
    const root = globalThis.document.documentElement;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = "";
    };
  }, []);

  const saveNow = useCallback(
    async (force = false): Promise<boolean> => {
      const state = useEditorStore.getState();
      if (!state.document || saving.current) return false;
      if (!force && state.saveStatus !== "unsaved") return true;
      saving.current = true;
      const snapshot = state.document;
      const snapshotSize = activeSizeRef.current;
      const snapshotBase = baseDocRef.current ?? snapshot;
      const snapshotVariants = { ...variantsRef.current };
      if (snapshotSize === baseSizeIdRef.current) {
        baseDocRef.current = snapshot;
      } else if (snapshotVariants[snapshotSize]) {
        snapshotVariants[snapshotSize] = {
          ...snapshotVariants[snapshotSize]!,
          document: snapshot,
        };
      }
      setSaveStatus("saving");
      try {
        const saved = await saveAdminTemplateDraft(
          template.id,
          snapshotSize === baseSizeIdRef.current ? snapshot : snapshotBase,
          {
            baseSizeId: baseSizeIdRef.current,
            variants: snapshotVariants,
          },
        );
        baseDocRef.current = saved.document;
        setBaseDocumentView(saved.document);
        const nextVariants = initialVariants({ ...template, draft: saved });
        variantsRef.current = nextVariants;
        setVariantMap(nextVariants);
        const current = useEditorStore.getState();
        const savedActive =
          snapshotSize === baseSizeIdRef.current
            ? saved.document
            : (saved.variants?.[snapshotSize]?.document ?? snapshot);
        if (current.document === snapshot) {
          current.markSavedDocument(savedActive);
          setSaveStatus("saved");
        } else {
          // Preserve edits made during the request and save them against the
          // version that just completed.
          current.markSavedBase(savedActive);
          setSaveStatus("unsaved");
        }
        setMessage(`Draft v${saved.version} saved`);
        setVersions((currentVersions) =>
          currentVersions.some((entry) => entry.id === saved.id)
            ? currentVersions.map((entry) => (entry.id === saved.id ? saved : entry))
            : [saved, ...currentVersions],
        );
        return true;
      } catch (cause) {
        setSaveStatus(
          "error",
          cause instanceof Error ? cause.message : "Could not save the template draft.",
        );
        setMessage(cause instanceof Error ? cause.message : "Could not save the template draft.");
        return false;
      } finally {
        saving.current = false;
      }
    },
    [setSaveStatus, template],
  );

  const switchActiveSize = useCallback(
    async (sizeKey: string) => {
      if (sizeKey === activeSizeRef.current) return;
      const state = useEditorStore.getState();
      if (state.saveStatus === "unsaved") {
        const saved = await saveNow(true);
        if (!saved) return;
      }
      captureActiveDocument();
      const target =
        sizeKey === baseSizeIdRef.current
          ? baseDocRef.current
          : (variantsRef.current[sizeKey]?.document ?? null);
      if (!target) {
        setMessage(`Generate the ${sizeKey} variant before editing it.`);
        return;
      }
      activeSizeRef.current = sizeKey;
      setActiveSize(sizeKey);
      useEditorStore.getState().replaceDocumentFromServer(target);
      setSaveStatus("saved");
    },
    [saveNow, setSaveStatus],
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

  const spread = useMemo(() => {
    if (!document) return null;
    return view.kind === "cover" ? document.cover : (document.spreads[view.index] ?? null);
  }, [document, view]);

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
      const saved = await saveNow(true);
      if (!saved) throw new Error("Save the draft before publishing.");
      const summary = changeSummary.trim();
      const result = await publishAdminTemplate(template.id, {
        document: baseDocRef.current ?? useEditorStore.getState().document ?? document,
        baseSizeId: baseSizeIdRef.current,
        variants: variantsRef.current,
        offerAutoAdaptedSizes,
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
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-surface-warm px-5">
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

  const project = fakeProject(template, document, libraryAssets);

  if (isPhone) {
    return (
      <div className="fixed inset-0 z-40 overflow-y-auto bg-surface-warm px-5 py-10">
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
      className="fixed inset-0 z-40 grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] bg-surface-warm text-ink-950"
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
        <EditorHistoryControls />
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
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!document}
          title="Open the shared book viewer with this draft and selected size variant."
          onClick={() => setViewerOpen(true)}
        >
          Preview
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={saveStatus === "saving"}
          title="Save the current draft now. Normal edits also autosave after a short pause."
          onClick={() => void saveNow(true)}
        >
          {saveStatus === "saving" ? "Saving…" : "Save draft"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          title="Review template findings before publishing."
          onClick={() => setPreflightOpen(true)}
        >
          Preflight
        </Button>
        <Button
          type="button"
          size="sm"
          title="Create an immutable published version after reviewing warnings."
          onClick={() => setPublishOpen(true)}
        >
          {role === "admin" ? "Publish" : "Submit for review"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          title="View draft and published versions, or roll back as an admin."
          onClick={() => setVersionsOpen(true)}
        >
          Versions
        </Button>
      </header>

      <div className="flex min-h-0 min-w-0 flex-col">
        <TemplateVariantTools
          templateId={template.id}
          role={role}
          baseSizeId={baseSizeId}
          activeSize={activeSize}
          baseDocument={baseDocumentView ?? document}
          variants={variantMap}
          offerAutoAdaptedSizes={offerAutoAdaptedSizes}
          saveCurrent={async () => {
            captureActiveDocument();
            const ok = await saveNow(true);
            if (!ok) throw new Error("Could not save the current draft before updating variants.");
          }}
          onDraft={applyServerDraft}
          onSwitchSize={switchActiveSize}
          onOfferAutoAdaptedSizesChange={async (value) => {
            const previous = offerAutoAdaptedSizes;
            setOfferAutoAdaptedSizes(value);
            try {
              const updated = await updateAdminTemplate(template.id, {
                offerAutoAdaptedSizes: value,
              });
              setOfferAutoAdaptedSizes(updated.offerAutoAdaptedSizes ?? value);
              setMessage(
                value
                  ? "Auto-adapted sizes will be offered to customers."
                  : "Only reviewed and custom sizes are offered to customers.",
              );
            } catch (error) {
              setOfferAutoAdaptedSizes(previous);
              throw error;
            }
          }}
        />
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-raised px-3 py-1.5">
          <span
            className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500"
            title="Select a photo frame or text element on the canvas first. Slot tools mark elements customers can fill, clear or lock them, and edit slot or spread options."
          >
            Slot tools
          </span>
          <Button
            type="button"
            size="sm"
            variant={selected?.templateSlot === "photo" ? "primary" : "secondary"}
            disabled={selected?.type !== "photo-frame"}
            title={
              selected?.type === "photo-frame"
                ? "Turn the selected photo frame into a customer photo slot."
                : "Select a photo frame on the canvas first."
            }
            onClick={() => setSlot("photo")}
          >
            Mark photo slot
          </Button>
          <Button
            type="button"
            size="sm"
            variant={selected?.templateSlot === "text" ? "primary" : "secondary"}
            disabled={selected?.type !== "text"}
            title={
              selected?.type === "text"
                ? "Turn the selected text element into a customer text slot."
                : "Select a text element on the canvas first."
            }
            onClick={() => setSlot("text")}
          >
            Mark text slot
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!selected?.templateSlot}
            title="Remove the customer slot behaviour from the selected element."
            onClick={() => setSlot(null)}
          >
            Clear slot
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!selected}
            title={
              selected
                ? "Prevent accidental moves or edits to the selected element."
                : "Select an element on the canvas first."
            }
            onClick={() => useEditorStore.getState().toggleLockSelected()}
          >
            {selected?.locked ? "Unlock" : "Lock"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!selected && !spread}
            title="Set slot labels, required/optional state, crop behaviour and page or spread layout options."
            onClick={() => setSlotOpen(true)}
          >
            Slot & spread settings
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            title="Edit the template palette, fonts, background and default photo look."
            onClick={() => setThemeOpen(true)}
          >
            Theme settings
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            title="Save the current spread as a reusable layout for this browser, or apply a saved layout."
            onClick={() => setLayoutsOpen(true)}
          >
            Saved layouts
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            title="Preview this template with test photos at different counts and orientations."
            onClick={() => {
              setPreviewTest(null);
              setPreviewTestOpen(true);
            }}
          >
            Test photos
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            title="Explain what each template editor tool does."
            onClick={() => setHelpOpen(true)}
          >
            Tool help
          </Button>
          {selected?.templateSlot ? (
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-800">
              {selected.templateSlotLabel ?? selected.templateSlot}
            </span>
          ) : null}
          <span className="ml-auto text-[11px] text-ink-600" role="status" aria-live="polite">
            {selectedIds.length === 0
              ? "Select a frame or text to use slot tools"
              : selectedIds.length === 1
                ? "1 element selected"
                : `${selectedIds.length} elements selected`}{" "}
            · {issues.length} preflight note{issues.length === 1 ? "" : "s"}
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
              {panel === "images" ? (
                <TemplateSamplePanel
                  assets={libraryAssets}
                  onUploaded={(asset) =>
                    setLibraryAssets((current) => [
                      asset,
                      ...current.filter((entry) => entry.id !== asset.id),
                    ])
                  }
                />
              ) : null}
              {panel === "layouts" ? <LayoutsPanel project={project} /> : null}
              {panel === "templates" ? <TemplatesPanel /> : null}
              {panel === "backgrounds" ? (
                <BackgroundsPanel
                  libraryAssets={libraryAssets.filter(
                    (asset) => asset.kind === "background" && asset.isActive,
                  )}
                />
              ) : null}
              {panel === "stickers" ? (
                <StickersPanel
                  libraryAssets={libraryAssets.filter(
                    (asset) =>
                      (asset.kind === "sticker" || asset.kind === "logo") && asset.isActive,
                  )}
                />
              ) : null}
            </section>
          </aside>

          <main
            id="editor-canvas-host"
            className="relative min-h-0 min-w-0 overflow-hidden bg-[radial-gradient(circle_at_50%_0%,#fffaf4_0%,#f4ede3_45%,#e9ddce_100%)]"
            tabIndex={-1}
          >
            <EditorTools />
            <EditorCanvas project={project} />
            <EditorInspector templateMode />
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

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="max-h-[86vh] w-[min(94vw,680px)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Template editor tools</DialogTitle>
            <DialogDescription>
              Select an element on the canvas first when a tool needs a target. Autosave runs after
              edits; Save draft forces an immediate save.
            </DialogDescription>
          </DialogHeader>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="font-semibold text-ink-950">Mark photo slot</dt>
              <dd className="text-ink-700">
                Turns the selected photo frame into an area customers fill with their own photos.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Mark text slot</dt>
              <dd className="text-ink-700">
                Turns the selected text element into customer-editable copy.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Clear slot</dt>
              <dd className="text-ink-700">
                Removes the customer slot behaviour from the selected element.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Lock / Unlock</dt>
              <dd className="text-ink-700">
                Prevents accidental moves or edits. Decorative elements should normally stay locked.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Slot &amp; spread settings</dt>
              <dd className="text-ink-700">
                Sets slot labels, required or optional state, crop behaviour and page or spread
                layout options.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Theme settings</dt>
              <dd className="text-ink-700">
                Edits the palette, Latin and Amharic fonts, background and default photo look.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Saved layouts</dt>
              <dd className="text-ink-700">
                Saves the current spread as a reusable layout in this browser and applies saved
                layouts to other spreads.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Test photos</dt>
              <dd className="text-ink-700">
                Previews the template with test photos at different counts and orientations.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Save draft</dt>
              <dd className="text-ink-700">
                Saves immediately. Normal edits also autosave after a short pause.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Preflight</dt>
              <dd className="text-ink-700">
                Lists findings before publishing. Critical findings block publishing; warnings must
                be acknowledged.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Versions</dt>
              <dd className="text-ink-700">
                Shows draft and published versions and lets admins roll back by publishing a copy of
                an earlier version.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink-950">Publish</dt>
              <dd className="text-ink-700">
                Creates an immutable published version. Existing customer books keep the version
                they started from.
              </dd>
            </div>
          </dl>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setHelpOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={themeOpen} onOpenChange={setThemeOpen}>
        <DialogContent className="max-h-[86vh] w-[min(94vw,620px)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Theme settings</DialogTitle>
            <DialogDescription>
              Edit the template palette, Latin and Amharic font pairing, background and default
              photo look. Applying the theme restyles text that uses theme text styles.
            </DialogDescription>
          </DialogHeader>
          {document ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const accent1 = String(data.get("accent1") ?? document.theme.accentColors[0]);
                const accent2 = String(data.get("accent2") ?? document.theme.accentColors[1]);
                const accent3 = String(data.get("accent3") ?? "");
                const look = String(data.get("defaultLook") ?? "none");
                const defaultLook =
                  look === "warm"
                    ? { warmth: 0.16, saturation: 0.08, brightness: 0.03 }
                    : look === "cool"
                      ? { warmth: -0.16, tint: 0.05 }
                      : look === "mono"
                        ? { blackAndWhite: true, contrast: 0.12 }
                        : look === "matte"
                          ? { contrast: -0.08, shadows: 0.1, saturation: -0.06 }
                          : {};
                useEditorStore.getState().execute({
                  type: "apply-theme",
                  theme: {
                    ...document.theme,
                    id: document.theme.id || "custom",
                    accentColors: [accent1, accent2, ...(accent3 ? [accent3] : [])],
                    fontPairing: {
                      display: String(data.get("displayFont") ?? "Fraunces"),
                      body: String(data.get("bodyFont") ?? "Manrope"),
                      ethiopic: String(data.get("ethiopicFont") ?? "Noto Serif Ethiopic"),
                    },
                    background: {
                      type: "color",
                      color: String(data.get("backgroundColor") ?? "#fffaf4"),
                      opacity: 1,
                    },
                    defaultLook,
                  },
                });
                setThemeOpen(false);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-xs font-semibold text-ink-700">
                  Accent 1
                  <input
                    name="accent1"
                    type="color"
                    defaultValue={document.theme.accentColors[0] ?? "#b85c38"}
                    className="mt-1 h-11 w-full rounded-md border border-line bg-white px-1"
                  />
                </label>
                <label className="text-xs font-semibold text-ink-700">
                  Accent 2
                  <input
                    name="accent2"
                    type="color"
                    defaultValue={document.theme.accentColors[1] ?? "#2f4b3f"}
                    className="mt-1 h-11 w-full rounded-md border border-line bg-white px-1"
                  />
                </label>
                <label className="text-xs font-semibold text-ink-700">
                  Accent 3 (optional)
                  <input
                    name="accent3"
                    type="color"
                    defaultValue={document.theme.accentColors[2] ?? "#e7d8c9"}
                    className="mt-1 h-11 w-full rounded-md border border-line bg-white px-1"
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-ink-700">
                  Display font
                  <input
                    name="displayFont"
                    defaultValue={document.theme.fontPairing.display}
                    className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-ink-700">
                  Body font
                  <input
                    name="bodyFont"
                    defaultValue={document.theme.fontPairing.body}
                    className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-ink-700">
                  Amharic/Ethiopic font
                  <input
                    name="ethiopicFont"
                    defaultValue={document.theme.fontPairing.ethiopic ?? "Noto Serif Ethiopic"}
                    className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-ink-700">
                  Background colour
                  <input
                    name="backgroundColor"
                    type="color"
                    defaultValue={
                      document.theme.background?.type === "color"
                        ? document.theme.background.color
                        : "#fffaf4"
                    }
                    className="mt-1 h-11 w-full rounded-md border border-line bg-white px-1"
                  />
                </label>
                <label className="text-xs font-semibold text-ink-700 sm:col-span-2">
                  Default photo look for template slots
                  <select
                    name="defaultLook"
                    defaultValue={document.theme.defaultLook?.blackAndWhite ? "mono" : "none"}
                    className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                  >
                    <option value="none">Camera original</option>
                    <option value="warm">Warm film</option>
                    <option value="cool">Cool editorial</option>
                    <option value="mono">Black and white</option>
                    <option value="matte">Soft matte</option>
                  </select>
                </label>
              </div>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setThemeOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit">Apply theme</Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={layoutsOpen} onOpenChange={setLayoutsOpen}>
        <DialogContent className="max-h-[86vh] w-[min(94vw,620px)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Saved spread layouts</DialogTitle>
            <DialogDescription>
              Save the current spread as a reusable layout for this browser, then apply it to
              another spread. Photo and text slot settings are preserved.
            </DialogDescription>
          </DialogHeader>
          {spread ? (
            <form
              className="flex flex-wrap items-end gap-2 rounded-lg border border-line bg-surface-muted p-3"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const name = String(data.get("layoutName") ?? "").trim();
                if (!name) return;
                const next = [
                  { name, elements: structuredClone(spread.elements) },
                  ...savedLayouts.filter((entry) => entry.name !== name),
                ].slice(0, 30);
                setSavedLayouts(next);
                window.localStorage.setItem("luma-template-layouts", JSON.stringify(next));
                event.currentTarget.reset();
              }}
            >
              <label className="min-w-48 flex-1 text-xs font-semibold text-ink-700">
                Layout name
                <input
                  name="layoutName"
                  maxLength={80}
                  placeholder="Two-up portrait"
                  className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                />
              </label>
              <Button type="submit" variant="secondary">
                Save current spread
              </Button>
            </form>
          ) : null}
          {savedLayouts.length === 0 ? (
            <p className="text-sm text-ink-600">No saved layouts yet.</p>
          ) : (
            <ul className="space-y-2">
              {savedLayouts.map((layout) => (
                <li
                  key={layout.name}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3"
                >
                  <span className="text-sm font-medium text-ink-900">
                    {layout.name}
                    <span className="ml-2 text-xs font-normal text-ink-500">
                      {layout.elements.length} elements
                    </span>
                  </span>
                  <span className="flex gap-2">
                    <button
                      type="button"
                      disabled={!spread}
                      className="inline-flex min-h-9 items-center rounded-md border border-line px-3 text-xs font-medium text-ink-900 hover:bg-surface-muted disabled:opacity-50"
                      onClick={() => {
                        const currentSpread = useEditorStore.getState().document;
                        if (!currentSpread || !spread) return;
                        const target =
                          view.kind === "cover"
                            ? currentSpread.cover
                            : currentSpread.spreads[view.index];
                        if (!target) return;
                        const elements = layout.elements.map((element, index) => ({
                          ...structuredClone(element),
                          id: createId("element"),
                          z: index,
                        }));
                        const done = useEditorStore.getState().execute({
                          type: "replace-photo-frames",
                          spreadId: target.id,
                          removeElementIds: target.elements.map((element) => element.id),
                          elements,
                        });
                        if (done) setLayoutsOpen(false);
                      }}
                    >
                      Apply to current spread
                    </button>
                    <button
                      type="button"
                      className="inline-flex min-h-9 items-center rounded-md border border-red-200 px-3 text-xs font-medium text-red-800 hover:bg-red-50"
                      onClick={() => {
                        const next = savedLayouts.filter((entry) => entry.name !== layout.name);
                        setSavedLayouts(next);
                        window.localStorage.setItem("luma-template-layouts", JSON.stringify(next));
                      }}
                    >
                      Delete
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setLayoutsOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={slotOpen} onOpenChange={setSlotOpen}>
        <DialogContent className="max-h-[86vh] w-[min(94vw,680px)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Slot and spread settings</DialogTitle>
            <DialogDescription>
              Choose how photos and text are filled. Optional and repeatable spreads adjust the book
              to the number of photos without touching locked decoration.
            </DialogDescription>
          </DialogHeader>
          {selected ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                if (selected.templateSlot === "photo" && selected.type === "photo-frame") {
                  useEditorStore.getState().execute({
                    type: "set-template-slot",
                    elementIds: [selected.id],
                    slot: "photo",
                    photo: {
                      orientation: String(data.get("orientation")) as
                        "any" | "portrait" | "landscape" | "square",
                      role: String(data.get("role")) as "hero" | "standard" | "detail",
                      priority: Number(data.get("priority") ?? 0),
                      mayBeEmpty: data.get("mayBeEmpty") === "on",
                    },
                  });
                } else if (selected.templateSlot === "text" && selected.type === "text") {
                  useEditorStore.getState().execute({
                    type: "set-template-slot",
                    elementIds: [selected.id],
                    slot: "text",
                    text: {
                      prompt: String(data.get("prompt") ?? "Add your text"),
                      maxChars: Number(data.get("maxChars") ?? 120),
                      field: String(data.get("field")) as
                        | "custom"
                        | "title"
                        | "subtitle"
                        | "caption"
                        | "date"
                        | "date_range"
                        | "place",
                      autoFit: data.get("autoFit") === "on",
                    },
                  });
                }
                const customerEditable = data.get("customerEditable") === "on";
                if (selected.customerEditable !== customerEditable) {
                  useEditorStore.getState().execute({
                    type: "set-customer-editable",
                    elementIds: [selected.id],
                    customerEditable,
                  });
                }
                setSlotOpen(false);
              }}
            >
              <p className="text-xs text-ink-600">
                Selected: <strong>{selected.type}</strong> ·{" "}
                {selected.templateSlot ?? "not a template slot"}
              </p>
              {selected.type === "photo-frame" ? (
                <div className="grid gap-3 rounded-lg border border-line bg-surface-muted p-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-ink-800">
                    Orientation
                    <select
                      name="orientation"
                      defaultValue={selected.templatePhotoSlot?.orientation ?? "any"}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    >
                      <option value="any">Any</option>
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                      <option value="square">Square</option>
                    </select>
                  </label>
                  <label className="text-xs font-medium text-ink-800">
                    Role
                    <select
                      name="role"
                      defaultValue={selected.templatePhotoSlot?.role ?? "standard"}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    >
                      <option value="standard">Standard</option>
                      <option value="hero">Hero (best quality)</option>
                      <option value="detail">Detail</option>
                    </select>
                  </label>
                  <label className="text-xs font-medium text-ink-800">
                    Priority (higher fills first)
                    <input
                      name="priority"
                      type="number"
                      min={0}
                      max={99}
                      defaultValue={selected.templatePhotoSlot?.priority ?? 0}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  <label className="mt-6 flex items-center gap-2 text-xs font-medium text-ink-800">
                    <input
                      type="checkbox"
                      name="mayBeEmpty"
                      defaultChecked={selected.templatePhotoSlot?.mayBeEmpty ?? true}
                    />
                    May stay empty
                  </label>
                </div>
              ) : null}
              {selected.type === "text" ? (
                <div className="grid gap-3 rounded-lg border border-line bg-surface-muted p-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-ink-800 sm:col-span-2">
                    Customer prompt
                    <input
                      name="prompt"
                      maxLength={120}
                      defaultValue={selected.templateTextSlot?.prompt ?? "Add your text"}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  <label className="text-xs font-medium text-ink-800">
                    Dynamic field
                    <select
                      name="field"
                      defaultValue={selected.templateTextSlot?.field ?? "custom"}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    >
                      <option value="custom">Custom text</option>
                      <option value="title">Title</option>
                      <option value="subtitle">Subtitle</option>
                      <option value="caption">Caption</option>
                      <option value="date">Date</option>
                      <option value="date_range">Date range</option>
                      <option value="place">Place</option>
                    </select>
                  </label>
                  <label className="text-xs font-medium text-ink-800">
                    Maximum characters
                    <input
                      name="maxChars"
                      type="number"
                      min={1}
                      max={2000}
                      defaultValue={selected.templateTextSlot?.maxChars ?? 120}
                      className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium text-ink-800 sm:col-span-2">
                    <input
                      type="checkbox"
                      name="autoFit"
                      defaultChecked={selected.templateTextSlot?.autoFit ?? false}
                    />
                    Shrink text to fit
                  </label>
                </div>
              ) : null}
              <label className="flex items-center gap-2 rounded-lg border border-line p-3 text-xs font-medium text-ink-800">
                <input
                  type="checkbox"
                  name="customerEditable"
                  defaultChecked={selected.customerEditable}
                />
                Customer can select and edit this element
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setSlotOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit">Apply slot settings</Button>
              </div>
            </form>
          ) : null}
          {spread ? (
            <form
              className="mt-5 space-y-3 border-t border-line pt-4"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                useEditorStore.getState().execute({
                  type: "set-spread-template",
                  spreadId: spread.id,
                  patch: {
                    templateType: String(data.get("templateType")) as
                      | "interior"
                      | "cover"
                      | "title"
                      | "hero"
                      | "grid"
                      | "caption"
                      | "quote"
                      | "closing"
                      | "back_cover"
                      | "custom",
                    repeatable: data.get("repeatable") === "on",
                    minRepeats: Number(data.get("minRepeats") ?? 0),
                    maxRepeats: Number(data.get("maxRepeats") ?? 1),
                    optional: data.get("optional") === "on",
                  },
                });
                setSlotOpen(false);
              }}
            >
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-500">
                Current spread{view.kind === "cover" ? " (cover)" : ` ${view.index + 1}`}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-ink-800">
                  Page type
                  <select
                    name="templateType"
                    defaultValue={spread.templateType}
                    className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                  >
                    {[
                      "interior",
                      "cover",
                      "title",
                      "hero",
                      "grid",
                      "caption",
                      "quote",
                      "closing",
                      "back_cover",
                      "custom",
                    ].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-6 flex items-center gap-2 text-xs font-medium text-ink-800">
                  <input type="checkbox" name="repeatable" defaultChecked={spread.repeatable} />
                  Repeatable spread
                </label>
                <label className="mt-6 flex items-center gap-2 text-xs font-medium text-ink-800">
                  <input type="checkbox" name="optional" defaultChecked={spread.optional} />
                  Optional (remove when photos are few)
                </label>
                <label className="text-xs font-medium text-ink-800">
                  Minimum repeats
                  <input
                    name="minRepeats"
                    type="number"
                    min={0}
                    max={20}
                    defaultValue={spread.minRepeats}
                    className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-ink-800">
                  Maximum repeats
                  <input
                    name="maxRepeats"
                    type="number"
                    min={1}
                    max={20}
                    defaultValue={spread.maxRepeats}
                    className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-2 text-sm"
                  />
                </label>
              </div>
              <div className="flex justify-end">
                <Button type="submit" variant="secondary">
                  Apply spread settings
                </Button>
              </div>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={previewTestOpen} onOpenChange={setPreviewTestOpen}>
        <DialogContent className="max-h-[86vh] w-[min(94vw,620px)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Preview with test photos</DialogTitle>
            <DialogDescription>
              Fill the current draft with 12, 20, 40 or 100 synthetic photos. Nothing is saved.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-medium text-ink-800">
              Photo count
              <select
                value={previewPhotoCount}
                onChange={(event) =>
                  setPreviewPhotoCount(Number(event.target.value) as 12 | 20 | 40 | 100)
                }
                className="mt-1 block min-h-10 rounded-md border border-line bg-white px-2 text-sm"
              >
                {[12, 20, 40, 100].map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-ink-800">
              Orientation
              <select
                value={previewOrientation}
                onChange={(event) =>
                  setPreviewOrientation(event.target.value as "mixed" | "portrait" | "landscape")
                }
                className="mt-1 block min-h-10 rounded-md border border-line bg-white px-2 text-sm"
              >
                <option value="mixed">Mixed</option>
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </label>
            <Button
              type="button"
              disabled={busy || !document}
              onClick={async () => {
                setBusy(true);
                setPublishError(null);
                try {
                  const result = await previewAdminTemplate(template.id, {
                    photoCount: previewPhotoCount,
                    orientation: previewOrientation,
                    ...(document ? { document } : {}),
                  });
                  setPreviewTest(result);
                } catch (cause) {
                  setPublishError(cause instanceof Error ? cause.message : "Preview failed.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Filling…" : "Run test fill"}
            </Button>
          </div>
          {previewTest ? (
            <div className="mt-4 space-y-3">
              <dl className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-surface-muted p-3 text-xs sm:grid-cols-5">
                <div>
                  <dt className="text-ink-500">Photos</dt>
                  <dd className="font-semibold text-ink-950">{previewTest.stats.photoCount}</dd>
                </div>
                <div>
                  <dt className="text-ink-500">Used</dt>
                  <dd className="font-semibold text-ink-950">{previewTest.stats.used}</dd>
                </div>
                <div>
                  <dt className="text-ink-500">Unused</dt>
                  <dd className="font-semibold text-ink-950">{previewTest.stats.unused}</dd>
                </div>
                <div>
                  <dt className="text-ink-500">Added spreads</dt>
                  <dd className="font-semibold text-ink-950">
                    {previewTest.stats.duplicatedSpreads}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-500">Removed spreads</dt>
                  <dd className="font-semibold text-ink-950">{previewTest.stats.removedSpreads}</dd>
                </div>
              </dl>
              {previewTest.warnings.length > 0 ? (
                <ul className="text-amber-900 space-y-1 text-xs">
                  {previewTest.warnings.map((warning) => (
                    <li key={warning.code}>{warning.message}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-success">Every photo found a slot.</p>
              )}
            </div>
          ) : null}
          {publishError ? (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
            >
              {publishError}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setPreviewTestOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
            <>
              <p
                className={
                  critical.length > 0
                    ? "rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
                    : warnings.length > 0
                      ? "border-amber-200 bg-amber-50 text-amber-950 rounded-lg border p-3 text-sm"
                      : "rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900"
                }
              >
                {critical.length > 0
                  ? `${critical.length} critical finding${critical.length === 1 ? "" : "s"} must be fixed before publishing.`
                  : warnings.length > 0
                    ? `${warnings.length} warning${warnings.length === 1 ? "" : "s"} can be acknowledged in the publish step.`
                    : `${issues.length} informational note${issues.length === 1 ? "" : "s"}; nothing blocks publishing.`}
              </p>
              <ul className="max-h-[46vh] space-y-2 overflow-y-auto pr-1">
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
            </>
          )}
          <DialogFooter className="sm:items-center">
            {critical.length > 0 ? (
              <p className="text-xs font-medium text-red-800 sm:mr-auto">
                Continue is disabled until critical findings are fixed.
              </p>
            ) : null}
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
                warning{warnings.length === 1 ? "" : "s"}
              </p>
              <p className="mt-1 text-xs text-ink-700">
                {critical.length > 0
                  ? "Resolve the critical findings before publishing. Warnings do not block publishing, but they need to be acknowledged."
                  : warnings.length > 0
                    ? "Warnings do not block publishing. Acknowledge them below to enable the publish button."
                    : "No blocking findings. You can publish this draft."}
              </p>
            </div>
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
            {issues.length > 0 ? (
              <details className="rounded-lg border border-line bg-surface-raised p-3 text-sm">
                <summary className="cursor-pointer font-medium text-ink-900">
                  Review {issues.length} preflight note{issues.length === 1 ? "" : "s"}
                </summary>
                <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-xs text-ink-700">
                  {issues.map((issue) => (
                    <li key={`${issue.code}-${issue.elementId ?? issue.spreadId ?? "global"}`}>
                      [{issue.severity}] {issue.message}
                    </li>
                  ))}
                </ul>
              </details>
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
          <DialogFooter className="sm:items-center">
            {critical.length > 0 || (warnings.length > 0 && !acknowledge) ? (
              <p className="text-xs font-medium text-ink-600 sm:mr-auto">
                {critical.length > 0
                  ? `Fix ${critical.length} critical finding${critical.length === 1 ? "" : "s"} to enable publishing.`
                  : "Acknowledge the warnings above to enable publishing."}
              </p>
            ) : null}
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

      {viewerOpen && document ? (
        <BookViewer
          document={document}
          photos={templatePreviewPhotos}
          title={`${template.name} · ${activeSize} draft`}
          onClose={() => setViewerOpen(false)}
          footer={<span>Template draft · {activeSize}</span>}
        />
      ) : null}
    </div>
  );
}
