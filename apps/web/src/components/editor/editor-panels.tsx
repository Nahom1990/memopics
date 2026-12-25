"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  accentContrastGuidance,
  defaultThemes,
  pagesPerSpread,
  type Background,
} from "@photobook/document";
import {
  backgroundPatterns,
  layoutPhotoCounts,
  layoutsFor,
  patternDataUrl,
  stickerCategories,
  stickerDataUrl,
  stickers,
  type CoverTarget,
  type LayoutDefinition,
  type LayoutKind,
} from "@photobook/layout";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@photobook/ui";
import { getProductRules, getSize } from "@photobook/projects";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useCopy } from "@/components/client-copy";
import type { TemplateAsset } from "@/lib/admin-template-api";
import {
  deletePhoto,
  fetchProject,
  recordEvent,
  type ProjectDetail,
  type ProjectPhoto,
} from "@/lib/project-client";

import { CheckCircleIcon, PlusIcon, TrashIcon } from "./editor-icons";
import {
  resolvePageTarget,
  targetForLayoutKind,
  type CoverPageMode,
  type InteriorPageMode,
} from "./editor-page-target";
import { useEditorStore } from "./editor-store";
import { useEditorRuntime } from "./editor-runtime";
import { projectPhotoPreviewItem } from "./photo-preview-data";
import { PhotoPreviewButton, PhotoPreviewProvider } from "./photo-preview";
import {
  defaultDirectionFor,
  filterPhotos,
  photoFilterCounts,
  photoFilterKeys,
  photoViewSortLabelKey,
  readPhotoView,
  sortPhotos,
  writePhotoView,
  type PhotoFilter,
  type PhotoSortKey,
  type PhotoViewState,
} from "./photo-sort";

const FAVOURITES_KEY = "luma:background-favourites";
const FEEDBACK_KEY = "luma:layout-feedback";

function readStoredList(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string")
      : [];
  } catch {
    return [];
  }
}

function photoAssetInput(photo: ProjectPhoto) {
  const dpis = Object.values(photo.dpi)
    .map((entry) => entry.dpi)
    .filter((value) => Number.isFinite(value) && value > 0);
  return {
    id: photo.id,
    ...(photo.width ? { widthPx: photo.width } : {}),
    ...(photo.height ? { heightPx: photo.height } : {}),
    ...(dpis.length > 0 ? { dpi: Math.max(...dpis) } : {}),
    ...(photo.templateAssetId ? { templateAssetId: photo.templateAssetId } : {}),
  };
}

function PanelHeader({
  title,
  description,
  meta,
}: {
  title: string;
  description?: string;
  meta?: string;
}) {
  return (
    <div className="border-b border-line px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-serif text-lg font-semibold text-ink-950">{title}</h2>
        {meta ? <p className="text-[11px] font-medium text-ink-500">{meta}</p> : null}
      </div>
      {description ? (
        <p className="mt-1 text-xs leading-relaxed text-ink-600">{description}</p>
      ) : null}
    </div>
  );
}

export function ImagesPanel({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const runtime = useEditorRuntime();
  const production = runtime.mode === "production";
  const queryClient = useQueryClient();
  const document = useEditorStore((state) => state.document);
  const addPhoto = useEditorStore((state) => state.addPhoto);
  const detachPhoto = useEditorStore((state) => state.detachPhoto);
  const setNotice = useEditorStore((state) => state.setNotice);
  const [viewState, setViewState] = useState<PhotoViewState>(() => readPhotoView(project.id));
  const [hideUsed, setHideUsed] = useState(false);
  const [dense, setDense] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ProjectPhoto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const dpiRules = getProductRules().dpi;
  const sizeKey = document?.product.size ?? project.productConfig?.size ?? "20x20";
  const sizeLabel = (() => {
    if (document?.product.sizeLabel) return document.product.sizeLabel;
    try {
      return getSize(sizeKey).label;
    } catch {
      return sizeKey;
    }
  })();
  const refreshPreview = useCallback(
    async (id: string) => {
      if (production) {
        const photo = project.photos.find((entry) => entry.id === id);
        return photo ? { previewUrl: photo.previewUrl, thumbUrl: photo.thumbUrl } : null;
      }
      const fresh = await fetchProject(project.id);
      const photo = fresh.photos.find((entry) => entry.id === id);
      return photo ? { previewUrl: photo.previewUrl, thumbUrl: photo.thumbUrl } : null;
    },
    [production, project.id, project.photos],
  );

  const usage = useMemo(() => {
    const counts = new Map<string, number>();
    if (document) {
      for (const spread of [document.cover, ...document.spreads]) {
        for (const element of spread.elements) {
          if (element.type === "photo-frame" && element.photoId) {
            counts.set(element.photoId, (counts.get(element.photoId) ?? 0) + 1);
          }
        }
      }
    }
    return counts;
  }, [document]);

  const photos = useMemo(
    () =>
      sortPhotos(
        project.photos.filter((photo) => photo.state !== "failed"),
        usage,
        viewState,
      ),
    [project.photos, usage, viewState],
  );
  const filteredPhotos = useMemo(
    () => filterPhotos(photos, usage, viewState.filter),
    [photos, usage, viewState.filter],
  );
  const visiblePhotos = hideUsed
    ? filteredPhotos.filter((photo) => (usage.get(photo.id) ?? 0) === 0)
    : filteredPhotos;
  const usedPhotos = photos.filter((photo) => (usage.get(photo.id) ?? 0) > 0).length;
  const filterCounts = useMemo(() => photoFilterCounts(photos, usage), [photos, usage]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollTopRef = useRef(0);

  useEffect(() => {
    writePhotoView(project.id, viewState);
  }, [project.id, viewState]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = Math.min(scrollTopRef.current, Math.max(0, element.scrollHeight));
  }, [viewState]);

  function setSortKey(key: PhotoSortKey) {
    setViewState((current) => ({ ...current, key, direction: defaultDirectionFor(key) }));
  }

  function toggleDirection() {
    setViewState((current) => ({
      ...current,
      direction: current.direction === "asc" ? "desc" : "asc",
    }));
  }

  function setFilter(filter: PhotoFilter) {
    setViewState((current) => ({ ...current, filter }));
  }
  const deleteUsage = pendingDelete ? (usage.get(pendingDelete.id) ?? 0) : 0;

  async function confirmDelete() {
    if (!pendingDelete || production) return;
    setDeleting(true);
    try {
      await deletePhoto(pendingDelete.id);
      detachPhoto(pendingDelete.id);
      await queryClient.invalidateQueries({ queryKey: ["project", project.id, "editor"] });
      setNotice(t("photoDeleted"));
      setPendingDelete(null);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : t("photoDeleteFailed"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <PhotoPreviewProvider
      panelRef={panelRef}
      currentSizeKey={sizeKey}
      currentSizeLabel={sizeLabel}
      dpiGood={dpiRules.good}
      dpiCaution={dpiRules.caution}
      refreshItem={refreshPreview}
    >
      <div ref={panelRef} className="flex min-h-0 flex-1 flex-col">
        <PanelHeader
          title={t("imagesTitle")}
          description={t("tapToAdd")}
          meta={t("usedCount", { used: usedPhotos, all: photos.length })}
        />

        <div className="space-y-2 border-b border-line px-3 py-2">
          <div className="space-y-2">
            <div className="flex items-end gap-1.5">
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-[11px] font-medium text-ink-600">
                <span>{t("sortPhotos")}</span>
                <select
                  value={viewState.key}
                  onChange={(event) => setSortKey(event.target.value as PhotoSortKey)}
                  className="min-h-9 w-full rounded-md border border-line bg-surface-raised px-2 text-xs text-ink-900"
                >
                  <option value="added">{t("sortAdded")}</option>
                  <option value="taken">{t("sortTaken")}</option>
                  <option value="name">{t("sortName")}</option>
                  <option value="used">{t("sortMostUsed")}</option>
                  <option value="unused">{t("sortUnusedFirst")}</option>
                  <option value="orientation">{t("sortOrientation")}</option>
                  <option value="quality">{t("sortQuality")}</option>
                  <option value="resolution">{t("sortResolution")}</option>
                </select>
              </label>
              <button
                type="button"
                onClick={toggleDirection}
                aria-label={
                  viewState.direction === "asc" ? t("sortAscending") : t("sortDescending")
                }
                title={viewState.direction === "asc" ? t("sortAscending") : t("sortDescending")}
                className="inline-flex min-h-9 items-center gap-1 rounded-md border border-line bg-surface-raised px-2 text-xs font-semibold text-ink-800 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                <span aria-hidden>{viewState.direction === "asc" ? "↑" : "↓"}</span>
                <span>{viewState.direction === "asc" ? t("ascending") : t("descending")}</span>
              </button>
            </div>
            <label className="flex flex-col gap-1 text-[11px] font-medium text-ink-600">
              <span>{t("filterPhotos")}</span>
              <select
                value={viewState.filter}
                onChange={(event) => setFilter(event.target.value as PhotoFilter)}
                className="min-h-9 w-full rounded-md border border-line bg-surface-raised px-2 text-xs text-ink-900"
              >
                {photoFilterKeys.map((filter) => (
                  <option key={filter} value={filter}>
                    {t(`filter_${filter}`)} ({filterCounts[filter]})
                  </option>
                ))}
              </select>
            </label>
            <p className="sr-only" role="status" aria-live="polite">
              {t("sortAnnouncement", {
                sort: t(photoViewSortLabelKey(viewState.key)),
                direction: viewState.direction === "asc" ? t("ascending") : t("descending"),
                count: visiblePhotos.length,
              })}
            </p>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-ink-600">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={hideUsed}
                onChange={(event) => setHideUsed(event.target.checked)}
                className="h-3.5 w-3.5 accent-brand-700"
              />
              {t("hideUsed")}
            </label>
            <button
              type="button"
              className="rounded-md border border-line px-2 py-1 text-[11px] text-ink-700 hover:bg-surface-muted"
              onClick={() => setDense((value) => !value)}
            >
              {dense ? t("largerThumbs") : t("smallerThumbs")}
            </button>
          </div>
        </div>

        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto p-3"
          onScroll={(event) => {
            scrollTopRef.current = event.currentTarget.scrollTop;
          }}
        >
          {visiblePhotos.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
              {photos.length === 0
                ? t("noPhotos")
                : hideUsed
                  ? t("allPhotosUsed")
                  : t("noPhotosMatch")}
            </div>
          ) : (
            <ul className={`grid gap-2 ${dense ? "grid-cols-3" : "grid-cols-2"}`}>
              {visiblePhotos.map((photo) => {
                const count = usage.get(photo.id) ?? 0;
                return (
                  <li key={photo.id} className="relative">
                    <PhotoPreviewButton
                      item={projectPhotoPreviewItem(photo, count)}
                      type="button"
                      draggable
                      className="group relative block w-full overflow-hidden rounded-lg border border-line bg-surface-muted text-left shadow-soft transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                      onClick={() => addPhoto(photo.id, photoAssetInput(photo))}
                      onDragStart={(event) => {
                        event.dataTransfer.setData("application/x-luma-photo", photo.id);
                        event.dataTransfer.effectAllowed = "copy";
                      }}
                      title={count > 0 ? t("timesUsed", { count }) : photo.filename}
                    >
                      <span className="block aspect-square">
                        {photo.thumbUrl || photo.previewUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={photo.thumbUrl ?? photo.previewUrl ?? ""}
                            alt=""
                            className="h-full w-full object-cover"
                            loading="lazy"
                            draggable={false}
                          />
                        ) : (
                          <span className="flex h-full items-center justify-center text-[10px] text-ink-500">
                            {photo.state}
                          </span>
                        )}
                      </span>
                      {count > 0 ? (
                        <span className="absolute right-1 top-1 min-w-5 rounded-full bg-ink-950/80 px-1.5 py-0.5 text-center text-[10px] font-semibold text-white">
                          {count}
                        </span>
                      ) : null}
                      {photo.state === "warning" ? (
                        <span className="bg-amber-500 absolute bottom-1 left-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold text-ink-950">
                          {t("lowResolution")}
                        </span>
                      ) : null}
                      <span className="sr-only">{photo.filename}</span>
                    </PhotoPreviewButton>
                    {!production ? (
                      <button
                        type="button"
                        className="absolute left-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-ink-950/75 text-white opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 group-hover:opacity-100"
                        onClick={() => setPendingDelete(photo)}
                        aria-label={t("deletePhoto")}
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="space-y-2 border-t border-line p-3">
          {production ? (
            <p className="rounded-md border border-line bg-surface-muted p-2 text-[11px] leading-relaxed text-ink-600">
              Photos come from the customer&apos;s final version. Reuse them freely in this
              production copy; uploads and photo deletions stay disabled here.
            </p>
          ) : (
            <>
              <Link
                href={`/projects/${project.id}/upload`}
                className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-md border border-line bg-surface-raised px-3 text-sm font-medium text-ink-900 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                <PlusIcon className="h-4 w-4" />
                {t("addPhotos")}
              </Link>
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled
                title={t("smartSoon")}
              >
                {t("smart")} · {t("smartSoon")}
              </Button>
            </>
          )}
        </div>

        <Dialog
          open={Boolean(pendingDelete)}
          onOpenChange={(open) => !open && setPendingDelete(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("deletePhotoTitle")}</DialogTitle>
              <DialogDescription>
                {deleteUsage > 0
                  ? t("deletePhotoUsedWarning", { count: deleteUsage })
                  : t("deletePhotoWarning")}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setPendingDelete(null)}>
                {t("cancel")}
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={deleting}
                onClick={() => void confirmDelete()}
              >
                {deleting ? t("deleting") : t("deletePhoto")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </PhotoPreviewProvider>
  );
}

export function TemplatesPanel() {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const applyTheme = useEditorStore((state) => state.applyTheme);
  const setAccentColors = useEditorStore((state) => state.setAccentColors);
  const setNotice = useEditorStore((state) => state.setNotice);
  const [pendingTheme, setPendingTheme] = useState<(typeof defaultThemes)[number] | null>(null);
  const accents = document?.theme.accentColors ?? defaultThemes[0]!.accentColors;
  const [customSlot, setCustomSlot] = useState(0);
  const [customColour, setCustomColour] = useState(accents[0] ?? "#b85c38");
  const guidance = accentContrastGuidance(customColour);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeader title={t("templatesTitle")} description={t("templatesBody")} />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {defaultThemes.map((theme) => {
          const active = document?.theme.id === theme.id;
          const background = theme.background;
          const backgroundStyle =
            background?.type === "pattern"
              ? {
                  backgroundImage: `url("${patternDataUrl(background.patternId, background.color)}")`,
                  backgroundColor: "#fffaf4",
                }
              : { backgroundColor: background?.type === "color" ? background.color : "#fffaf4" };
          return (
            <button
              key={theme.id}
              type="button"
              className={`block w-full rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                active
                  ? "border-brand-700 bg-brand-50"
                  : "border-line bg-surface-raised hover:bg-surface-muted"
              }`}
              onClick={() => setPendingTheme(theme)}
            >
              <span className="flex items-start justify-between gap-2">
                <span>
                  <span className="block text-sm font-semibold text-ink-950">
                    {t(`theme_${theme.id}`)}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-ink-600">
                    {theme.fontPairing.display} · {theme.fontPairing.body}
                  </span>
                </span>
                {active ? <CheckCircleIcon className="h-5 w-5 shrink-0 text-brand-700" /> : null}
              </span>
              <span
                className="mt-3 flex h-16 overflow-hidden rounded-md border border-ink-950/10"
                style={backgroundStyle}
              >
                <span className="flex flex-1 flex-col justify-end gap-1 p-2">
                  <span
                    className="h-1.5 w-12 rounded-full"
                    style={{ backgroundColor: theme.accentColors[0] }}
                  />
                  <span
                    className="h-1.5 w-8 rounded-full opacity-70"
                    style={{ backgroundColor: theme.accentColors[1] }}
                  />
                </span>
                <span className="flex w-10 flex-col gap-1 p-1.5">
                  {theme.accentColors.map((color) => (
                    <span
                      key={color}
                      className="flex-1 rounded-sm"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </span>
              </span>
            </button>
          );
        })}

        <section className="rounded-xl border border-line bg-surface-raised p-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
            {t("accentColours")}
          </h3>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-600">{t("accentBody")}</p>
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {defaultThemes.map((theme) => (
              <button
                key={`accents-${theme.id}`}
                type="button"
                onClick={() => setAccentColors([...theme.accentColors])}
                className="flex overflow-hidden rounded-md border border-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                aria-label={t("accentPalette", { name: t(`theme_${theme.id}`) })}
                title={t(`theme_${theme.id}`)}
              >
                {theme.accentColors.map((color) => (
                  <span key={color} className="h-6 flex-1" style={{ backgroundColor: color }} />
                ))}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-1">
            {accents.map((color, index) => (
              <button
                key={`${color}-${index}`}
                type="button"
                aria-pressed={customSlot === index}
                onClick={() => {
                  setCustomSlot(index);
                  setCustomColour(color);
                }}
                className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                  customSlot === index
                    ? "border-brand-700 bg-brand-50 text-brand-800"
                    : "border-line text-ink-600"
                }`}
              >
                {t("accentNumber", { number: index + 1 })}
              </button>
            ))}
          </div>
          <label className="mt-2 flex items-center justify-between gap-2 text-[11px] text-ink-600">
            <span>{t("accentCustom")}</span>
            <input
              type="color"
              value={customColour}
              onChange={(event) => setCustomColour(event.target.value)}
              className="h-8 w-12 cursor-pointer rounded border border-line bg-surface-raised p-0.5"
              aria-label={t("accentCustom")}
            />
          </label>
          <p
            className={`mt-1 text-[10px] leading-relaxed ${
              guidance.message === "good"
                ? "text-emerald-700"
                : guidance.message === "limited"
                  ? "text-amber-700"
                  : "text-red-700"
            }`}
          >
            {t(`contrast_${guidance.message}`, {
              ratio: Math.max(guidance.onLight, guidance.onDark).toFixed(1),
            })}
          </p>
          <button
            type="button"
            onClick={() => {
              const next = [...accents];
              next[customSlot] = customColour.toLowerCase();
              setAccentColors(next);
            }}
            className="mt-2 w-full rounded-full bg-ink-950 px-3 py-1.5 text-[11px] font-semibold text-cream"
          >
            {t("accentApply")}
          </button>
        </section>
      </div>
      <div className="border-t border-line p-3">
        <p className="rounded-lg bg-surface-muted p-3 text-[11px] leading-relaxed text-ink-600">
          {t("themesApplyNote")}
        </p>
      </div>

      <Dialog open={Boolean(pendingTheme)} onOpenChange={(open) => !open && setPendingTheme(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("applyThemeTitle")}</DialogTitle>
            <DialogDescription>{t("applyThemeWarning")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setPendingTheme(null)}>
              {t("cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (!pendingTheme) return;
                applyTheme(pendingTheme);
                setNotice(t("themeApplied"));
                setPendingTheme(null);
              }}
            >
              {t("applyTheme")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function LayoutPreview({ layout }: { layout: LayoutDefinition }) {
  const ratio =
    layout.kind === "spread"
      ? "aspect-[2/1]"
      : layout.kind === "cover"
        ? "aspect-[3/4]"
        : "aspect-square";
  return (
    <span
      className={`relative block overflow-hidden rounded-md border border-ink-950/10 bg-cream ${ratio}`}
    >
      {layout.frames.map((frame, index) => (
        <span
          key={`${layout.id}-${index}`}
          className="absolute rounded-[2px] border border-brand-700/25 bg-brand-700/15"
          style={{
            left: `${frame.x * 100}%`,
            top: `${frame.y * 100}%`,
            width: `${frame.w * 100}%`,
            height: `${frame.h * 100}%`,
          }}
        />
      ))}
      {layout.textSlots?.map((slot, index) => (
        <span
          key={`${layout.id}-text-${index}`}
          className="absolute rounded-[1px] bg-ink-700/35"
          style={{
            left: `${slot.x * 100}%`,
            top: `${(slot.y + slot.h / 2) * 100}%`,
            width: `${slot.w * 100}%`,
            height: "1.5px",
          }}
        />
      ))}
    </span>
  );
}

export function LayoutsPanel({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const runtime = useEditorRuntime();
  const production = runtime.mode === "production";
  const view = useEditorStore((state) => state.view);
  const document = useEditorStore((state) => state.document);
  const pageMode = useEditorStore((state) => state.pageMode);
  const activePage = useEditorStore((state) => state.activePage);
  const lastClickedPage = useEditorStore((state) => state.lastClickedPage);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const applyLayout = useEditorStore((state) => state.applyLayout);
  const setNotice = useEditorStore((state) => state.setNotice);
  const [kind, setKind] = useState<LayoutKind>(view.kind === "cover" ? "cover" : "one-page");
  const [photoCount, setPhotoCount] = useState<number | "all">("all");
  const [orientation, setOrientation] = useState<
    "all" | "portrait" | "landscape" | "mixed" | "any"
  >("all");
  const [target, setTarget] = useState<CoverTarget | "all">("all");
  const [rated, setRated] = useState<string | null>(null);
  const [gutterDismissed, setGutterDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(`luma:gutter-warning:${project.id}`) === "dismissed";
    } catch {
      return false;
    }
  });
  const binding = project.productConfig?.binding ?? document?.product.binding ?? null;
  const perfectBound = binding === "hardcover";
  const wireo = binding === "wireo";
  const fullSpreadWidthMm = document ? document.product.trimWidthMm * pagesPerSpread(document) : 0;
  const layoutDpiPx = fullSpreadWidthMm > 0 ? Math.ceil((fullSpreadWidthMm / 25.4) * 200) : 0;
  const targetInput = document
    ? { document, view, pageMode, activePage, lastClickedPage, selectedIds }
    : null;
  const resolved = useMemo(
    () => (targetInput ? resolvePageTarget(targetInput) : null),
    // The target must follow page clicks and selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [document, view, pageMode, activePage, lastClickedPage, selectedIds],
  );
  const [interiorMode, setInteriorMode] = useState<InteriorPageMode>(
    resolved?.kind === "interior" ? resolved.mode : "left",
  );
  const [coverMode, setCoverMode] = useState<CoverPageMode>(
    resolved?.kind === "cover" ? resolved.mode : "front",
  );
  const spreadPages = document
    ? view.kind === "cover"
      ? 3
      : (document.spreads[view.index]?.pages.length ?? 2)
    : 2;

  useEffect(() => {
    // Keep the target selector in step with the page that was clicked.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (resolved?.kind === "interior") setInteriorMode(resolved.mode);
    if (resolved?.kind === "cover") setCoverMode(resolved.mode);
  }, [resolved?.kind, resolved?.mode, resolved?.label]);

  useEffect(() => {
    // Wire-O is a single-page product; spread layouts cannot be printed.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (wireo && kind === "spread") setKind("one-page");
  }, [kind, wireo]);

  function dismissGutterWarning() {
    setGutterDismissed(true);
    try {
      window.localStorage.setItem(`luma:gutter-warning:${project.id}`, "dismissed");
    } catch {
      // Best-effort dismissal.
    }
  }

  useEffect(() => {
    // A spread layout always fills both pages.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (kind === "spread") setInteriorMode("both");
  }, [kind]);

  useEffect(() => {
    // Mirror the cover target into the cover-layout filter.
    if (view.kind === "cover") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTarget(coverMode === "back" || coverMode === "front" ? coverMode : "all");
    }
  }, [coverMode, view.kind]);

  const applyTarget = targetInput
    ? targetForLayoutKind(targetInput, kind, view.kind === "cover" ? coverMode : interiorMode)
    : null;

  const filtered = useMemo(
    () =>
      layoutsFor({
        kind: wireo && kind === "spread" ? "one-page" : kind,
        ...(photoCount === "all" ? {} : { photoCount }),
        orientation,
        ...(kind === "cover" ? { target } : {}),
      }),
    [kind, photoCount, orientation, target, wireo],
  );
  const counts = layoutPhotoCounts(kind);
  const availablePhotos = project.photos
    .filter((photo) => photo.state === "ready" || photo.state === "warning")
    .map(photoAssetInput);

  function rate(layout: LayoutDefinition, value: "up" | "down") {
    const entry = `${layout.id}:${value}`;
    try {
      const previous = readStoredList(FEEDBACK_KEY);
      window.localStorage.setItem(FEEDBACK_KEY, JSON.stringify([...previous.slice(-40), entry]));
    } catch {
      // Local feedback is best-effort.
    }
    setRated(entry);
    if (!production) {
      recordEvent(project.id, "layout_rating", {
        rating: value === "up" ? "useful" : "not_useful",
      });
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeader title={t("layoutsTitle")} description={t("layoutsBody")} />
      <div className="space-y-2 border-b border-line px-3 py-2">
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-surface-muted p-1">
          {(
            [
              ["one-page", t("layoutOnePage")],
              ...(wireo ? [] : [["spread", t("layoutSpread")] as const]),
              ["cover", t("layoutCover")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`rounded-md px-2 py-1.5 text-[11px] font-semibold ${
                kind === value ? "bg-surface-raised text-ink-950 shadow-soft" : "text-ink-600"
              }`}
              onClick={() => setKind(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <select
            aria-label={t("photoCountFilter")}
            value={photoCount}
            onChange={(event) =>
              setPhotoCount(event.target.value === "all" ? "all" : Number(event.target.value))
            }
            className="min-h-8 flex-1 rounded-md border border-line bg-surface-raised px-2 text-xs text-ink-900"
          >
            <option value="all">{t("anyPhotoCount")}</option>
            {counts.map((count) => (
              <option key={count} value={count}>
                {t("photoCount", { count })}
              </option>
            ))}
          </select>
          <select
            aria-label={t("orientationFilter")}
            value={orientation}
            onChange={(event) => setOrientation(event.target.value as typeof orientation)}
            className="min-h-8 flex-1 rounded-md border border-line bg-surface-raised px-2 text-xs text-ink-900"
          >
            <option value="all">{t("anyOrientation")}</option>
            <option value="portrait">{t("portrait")}</option>
            <option value="landscape">{t("landscape")}</option>
            <option value="mixed">{t("mixed")}</option>
          </select>
        </div>
        <div className="rounded-lg border border-line bg-surface-muted/60 p-2">
          <p className="text-[11px] font-semibold text-ink-800" aria-live="polite">
            {t("applyingTo", { target: applyTarget?.label ?? t("leftPage") })}
          </p>
          <div
            className={`mt-1.5 grid gap-1 rounded-md bg-surface-muted p-1 ${
              view.kind === "cover" ? "grid-cols-2" : "grid-cols-3"
            }`}
            role="group"
            aria-label={t("layoutTarget")}
          >
            {view.kind === "cover" ? (
              (
                [
                  ["front", t("frontCover")],
                  ["back", t("backCover")],
                  ...(wireo ? [] : [["spine", t("spineLabel")] as const]),
                  ["whole", t("wholeWrapLabel")],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={coverMode === value}
                  className={`rounded px-2 py-1.5 text-[11px] font-semibold ${
                    coverMode === value
                      ? "bg-surface-raised text-ink-950 shadow-soft"
                      : "text-ink-600"
                  }`}
                  onClick={() => setCoverMode(value)}
                >
                  {label}
                </button>
              ))
            ) : spreadPages > 1 ? (
              (
                [
                  ["left", t("leftPage")],
                  ["right", t("rightPage")],
                  ["both", t("bothPages")],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={interiorMode === value}
                  disabled={kind === "spread" && value !== "both"}
                  className={`rounded px-2 py-1.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-45 ${
                    interiorMode === value
                      ? "bg-surface-raised text-ink-950 shadow-soft"
                      : "text-ink-600"
                  }`}
                  onClick={() => setInteriorMode(value)}
                >
                  {label}
                </button>
              ))
            ) : (
              <p className="col-span-3 px-2 py-1.5 text-[11px] text-ink-600">
                {t("singlePageTarget")}
              </p>
            )}
          </div>
          {resolved?.defaulted && applyTarget ? (
            <p className="mt-1 text-[10px] text-ink-500">{t("defaultTargetHint")}</p>
          ) : null}
        </div>
        {kind === "spread" && perfectBound && !gutterDismissed ? (
          <div
            role="status"
            className="border-amber-300 bg-amber-50 text-amber-950 flex items-start gap-2 rounded-lg border p-2 text-[11px] leading-relaxed"
          >
            <p className="min-w-0 flex-1">{t("gutterWarning")}</p>
            <button
              type="button"
              onClick={dismissGutterWarning}
              aria-label={t("dismiss")}
              className="text-amber-950 hover:bg-amber-100 focus-visible:ring-amber-700 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2"
            >
              ×
            </button>
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {filtered.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
            {t("noLayouts")}
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-2">
            {filtered.map((layout) => (
              <li key={layout.id}>
                <button
                  type="button"
                  className="block w-full rounded-lg border border-line bg-surface-raised p-2 text-left hover:border-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                  title={layoutDpiPx > 0 ? t("layoutDpiHint", { px: layoutDpiPx }) : undefined}
                  onClick={() => {
                    if (!applyTarget) return;
                    if (applyLayout(layout, applyTarget, availablePhotos)) {
                      setNotice(t("layoutAppliedTo", { target: applyTarget.label }));
                    }
                  }}
                >
                  <LayoutPreview layout={layout} />
                  <span className="mt-1.5 block text-[11px] font-semibold leading-tight text-ink-900">
                    {layout.name}
                  </span>
                  <span className="mt-0.5 block text-[10px] text-ink-500">
                    {t("photoCount", { count: layout.photoCount })}
                  </span>
                </button>
                <span className="mt-1 flex items-center justify-between gap-1">
                  <span className="text-[10px] text-ink-500">{t("wasThisUseful")}</span>
                  <span className="flex gap-1">
                    <button
                      type="button"
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        rated === `${layout.id}:up`
                          ? "bg-brand-700 text-white"
                          : "bg-surface-muted text-ink-600"
                      }`}
                      onClick={() => rate(layout, "up")}
                      aria-label={t("layoutHelpful")}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        rated === `${layout.id}:down`
                          ? "bg-brand-700 text-white"
                          : "bg-surface-muted text-ink-600"
                      }`}
                      onClick={() => rate(layout, "down")}
                      aria-label={t("layoutNotHelpful")}
                    >
                      ↓
                    </button>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {rated ? (
        <p className="border-t border-line px-3 py-2 text-[11px] text-ink-600">
          {t("layoutFeedbackThanks")}
        </p>
      ) : null}
    </div>
  );
}

export function BackgroundsPanel({ libraryAssets = [] }: { libraryAssets?: TemplateAsset[] }) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const addPhoto = useEditorStore((state) => state.addPhoto);
  const view = useEditorStore((state) => state.view);
  const setBackground = useEditorStore((state) => state.setBackground);
  const spread = useEditorStore((state) =>
    state.document
      ? state.view.kind === "cover"
        ? state.document.cover
        : state.document.spreads[state.view.index]
      : null,
  );
  const [target, setTarget] = useState<"whole" | "back" | "spine" | "front">("whole");
  const [favourites, setFavourites] = useState<string[]>(() => readStoredList(FAVOURITES_KEY));
  const wireo = document?.product.binding === "wireo";
  const zoneBackground =
    view.kind === "cover" && target !== "whole"
      ? (spread?.coverBackgrounds?.[target] ?? spread?.background)
      : spread?.background;
  const applyBackground = (next: Background) => setBackground(next, target);

  useEffect(() => {
    if (view.kind !== "cover") return;
    const stored = spread?.coverBackgrounds?.target;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (stored) setTarget(wireo && stored === "spine" ? "whole" : stored);
  }, [spread?.coverBackgrounds?.target, view.kind, wireo]);

  const colours = useMemo(
    () => [
      ...new Set([
        ...(document?.theme.accentColors ?? []),
        "#fffaf4",
        "#f5e8dd",
        "#f3d9c9",
        "#dbe7df",
        "#e8e3f0",
        "#101827",
        "#1f2937",
      ]),
    ],
    [document?.theme.accentColors],
  );
  const background = zoneBackground;
  const activeColor =
    background?.type === "color" || background?.type === "pattern" ? background.color : "#fffaf4";
  const activeOpacity =
    background?.type === "color" || background?.type === "pattern" ? background.opacity : 1;
  const activeScale = background?.type === "pattern" ? background.scale : 1;

  function toggleFavourite(color: string) {
    const next = favourites.includes(color)
      ? favourites.filter((entry) => entry !== color)
      : [...favourites, color];
    setFavourites(next);
    try {
      window.localStorage.setItem(FAVOURITES_KEY, JSON.stringify(next));
    } catch {
      // Favourites are best-effort.
    }
  }

  function updateColour(color: string) {
    if (background?.type === "pattern") {
      applyBackground({ ...background, color });
    } else {
      applyBackground({ type: "color", color, opacity: activeOpacity });
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeader
        title={t("backgroundsTitle")}
        description={t("backgroundsBody")}
        meta={view.kind === "cover" ? t("cover") : t("spread")}
      />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {view.kind === "cover" ? (
          <section className="rounded-lg border border-line bg-surface-muted/60 p-2">
            <p className="text-[11px] font-semibold text-ink-800" aria-live="polite">
              {t("backgroundApplyingTo", {
                target:
                  target === "whole"
                    ? t("wholeWrapLabel")
                    : target === "spine"
                      ? t("spineLabel")
                      : target === "back"
                        ? t("backCover")
                        : t("frontCover"),
              })}
            </p>
            <div
              className="mt-1.5 grid grid-cols-2 gap-1 rounded-md bg-surface-muted p-1"
              role="group"
              aria-label={t("backgroundTarget")}
            >
              {(
                [
                  ["whole", t("wholeWrapLabel")],
                  ["back", t("backCover")],
                  ...(wireo ? [] : [["spine", t("spineLabel")] as const]),
                  ["front", t("frontCover")],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={target === value}
                  className={`rounded px-2 py-1.5 text-[11px] font-semibold ${
                    target === value ? "bg-surface-raised text-ink-950 shadow-soft" : "text-ink-600"
                  }`}
                  onClick={() => setTarget(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
        ) : null}
        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
            {t("colours")}
          </h3>
          <div className="mt-2 grid grid-cols-5 gap-1.5">
            {colours.map((color) => (
              <span key={color} className="relative">
                <button
                  type="button"
                  className="block aspect-square w-full rounded-md border border-ink-950/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                  style={{ backgroundColor: color }}
                  onClick={() => updateColour(color)}
                  aria-label={t("useColour", { color })}
                />
                <button
                  type="button"
                  className="absolute -right-1 -top-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-surface-raised text-[9px] text-ink-700 shadow-soft"
                  onClick={() => toggleFavourite(color)}
                  aria-label={favourites.includes(color) ? t("removeFavourite") : t("addFavourite")}
                >
                  {favourites.includes(color) ? "★" : "☆"}
                </button>
              </span>
            ))}
          </div>
          {favourites.length > 0 ? (
            <div className="mt-2">
              <p className="text-[10px] font-medium text-ink-500">{t("favourites")}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {favourites.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className="h-6 w-6 rounded-full border border-ink-950/10"
                    style={{ backgroundColor: color }}
                    onClick={() => updateColour(color)}
                    aria-label={t("useColour", { color })}
                  />
                ))}
              </div>
            </div>
          ) : null}
          <label className="mt-3 flex items-center justify-between gap-2 text-[11px] text-ink-600">
            <span>{t("customColour")}</span>
            <input
              type="color"
              value={activeColor}
              onChange={(event) => updateColour(event.target.value)}
              className="h-8 w-12 cursor-pointer rounded border border-line bg-surface-raised p-0.5"
            />
          </label>
          <div className="mt-3">
            <p className="text-[11px] font-medium text-ink-600">{t("backgroundAccent")}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              <button
                type="button"
                aria-pressed={
                  background?.type !== "color" && background?.type !== "pattern"
                    ? true
                    : (background.accentSlot ?? null) === null
                }
                onClick={() => {
                  if (background?.type === "color" || background?.type === "pattern") {
                    applyBackground({ ...background, accentSlot: null });
                  }
                }}
                className="rounded-full border border-line px-2 py-0.5 text-[10px] font-medium text-ink-600"
              >
                {t("accentNone")}
              </button>
              {(document?.theme.accentColors ?? []).map((color, index) => (
                <button
                  key={color}
                  type="button"
                  aria-pressed={
                    (background?.type === "color" || background?.type === "pattern") &&
                    background.accentSlot === index
                  }
                  onClick={() => {
                    if (background?.type === "pattern") {
                      applyBackground({ ...background, accentSlot: index });
                    } else {
                      applyBackground({
                        type: "color",
                        color: activeColor,
                        opacity: activeOpacity,
                        accentSlot: index,
                      });
                    }
                  }}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-line text-[9px] font-semibold text-ink-700"
                  style={{ backgroundColor: color }}
                  title={t("accentNumber", { number: index + 1 })}
                  aria-label={t("accentNumber", { number: index + 1 })}
                >
                  <span className="rounded bg-white/80 px-1">{index + 1}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
            {t("patterns")}
          </h3>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {backgroundPatterns.map((pattern) => (
              <button
                key={pattern.id}
                type="button"
                className={`overflow-hidden rounded-lg border text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                  background?.type === "pattern" && background.patternId === pattern.id
                    ? "border-brand-700"
                    : "border-line"
                }`}
                onClick={() =>
                  applyBackground({
                    type: "pattern",
                    patternId: pattern.id,
                    color: activeColor,
                    opacity: 0.4,
                    scale: 1,
                  })
                }
              >
                <span
                  className="block h-12 bg-cream"
                  style={{
                    backgroundImage: `url("${patternDataUrl(pattern.id, activeColor)}")`,
                    backgroundSize: "36px 36px",
                  }}
                />
                <span className="block px-2 py-1 text-[10px] font-medium text-ink-700">
                  {pattern.label}
                </span>
              </button>
            ))}
          </div>
        </section>

        {libraryAssets.length > 0 ? (
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
              Library backgrounds
            </h3>
            <p className="mt-1 text-[10px] text-ink-500">
              Licensed template assets. They are added as a full-bleed photo layer and do not enter
              customer photo libraries.
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {libraryAssets.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  className="overflow-hidden rounded-lg border border-line text-left hover:border-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                  onClick={() =>
                    addPhoto(asset.id, {
                      widthPx: asset.widthPx,
                      heightPx: asset.heightPx,
                      templateAssetId: asset.id,
                    })
                  }
                  title={`${asset.name} · ${asset.licence}`}
                >
                  <span className="block h-12 bg-surface-muted">
                    {asset.thumbUrl || asset.previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={asset.thumbUrl || asset.previewUrl}
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : null}
                  </span>
                  <span className="block truncate px-2 py-1 text-[10px] font-medium text-ink-700">
                    {asset.name}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <section className="space-y-2 rounded-lg bg-surface-muted p-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
            {t("editBackground")}
          </h3>
          <label className="flex items-center justify-between gap-2 text-[11px] text-ink-700">
            <span>{t("opacity")}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={activeOpacity}
              onChange={(event) => {
                const opacity = Number(event.target.value);
                if (background?.type === "pattern") applyBackground({ ...background, opacity });
                else applyBackground({ type: "color", color: activeColor, opacity });
              }}
              className="w-24 accent-brand-700"
            />
          </label>
          {background?.type === "pattern" ? (
            <label className="flex items-center justify-between gap-2 text-[11px] text-ink-700">
              <span>{t("scale")}</span>
              <input
                type="range"
                min={0.4}
                max={3}
                step={0.1}
                value={activeScale}
                onChange={(event) =>
                  applyBackground({ ...background, scale: Number(event.target.value) })
                }
                className="w-24 accent-brand-700"
              />
            </label>
          ) : null}
          <button
            type="button"
            className="text-[11px] font-medium text-brand-700 underline-offset-2 hover:underline"
            onClick={() => applyBackground({ type: "none" })}
          >
            {t("noBackground")}
          </button>
        </section>
      </div>
    </div>
  );
}

export function StickersPanel({ libraryAssets = [] }: { libraryAssets?: TemplateAsset[] }) {
  const t = useCopy("editor");
  const addSticker = useEditorStore((state) => state.addSticker);
  const addPhoto = useEditorStore((state) => state.addPhoto);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof stickerCategories)[number]>("all");
  const [tint, setTint] = useState("#be185d");

  const filtered = stickers.filter((sticker) => {
    if (category !== "all" && sticker.category !== category) return false;
    if (!query.trim()) return true;
    return sticker.label.toLowerCase().includes(query.trim().toLowerCase());
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeader title={t("stickersTitle")} description={t("stickersBody")} />
      <div className="space-y-2 border-b border-line px-3 py-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("searchStickers")}
          className="min-h-8 w-full rounded-md border border-line bg-surface-raised px-2 text-xs text-ink-900"
        />
        <div className="flex flex-wrap gap-1">
          {stickerCategories.map((value) => (
            <button
              key={value}
              type="button"
              className={`rounded-full px-2 py-1 text-[10px] font-medium ${
                category === value ? "bg-brand-700 text-white" : "bg-surface-muted text-ink-600"
              }`}
              onClick={() => setCategory(value)}
            >
              {t(`stickerCategory_${value}`)}
            </button>
          ))}
        </div>
        <label className="flex items-center justify-between gap-2 text-[11px] text-ink-600">
          <span>{t("stickerTint")}</span>
          <input
            type="color"
            value={tint}
            onChange={(event) => setTint(event.target.value)}
            className="h-7 w-12 cursor-pointer rounded border border-line bg-surface-raised p-0.5"
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {filtered.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
            {t("noStickers")}
          </p>
        ) : (
          <ul className="grid grid-cols-3 gap-2">
            {filtered.map((sticker) => (
              <li key={sticker.id}>
                <button
                  type="button"
                  draggable
                  className="block w-full rounded-lg border border-line bg-surface-raised p-1.5 hover:border-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                  onClick={() => addSticker(sticker.id, tint)}
                  onDragStart={(event) => {
                    event.dataTransfer.setData("application/x-luma-sticker", sticker.id);
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                  title={sticker.label}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={stickerDataUrl(sticker.id, tint)}
                    alt=""
                    className="mx-auto h-12 w-12"
                    draggable={false}
                  />
                  <span className="sr-only">{sticker.label}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {libraryAssets.length > 0 ? (
          <section className="mt-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">
              Library stickers and logos
            </h3>
            <p className="mt-1 text-[10px] text-ink-500">
              Licensed template assets. Add one as an image layer; the publish check records its
              licence.
            </p>
            <ul className="mt-2 grid grid-cols-3 gap-2">
              {libraryAssets.map((asset) => (
                <li key={asset.id}>
                  <button
                    type="button"
                    className="block w-full rounded-lg border border-line bg-surface-raised p-1.5 hover:border-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                    onClick={() =>
                      addPhoto(asset.id, {
                        widthPx: asset.widthPx,
                        heightPx: asset.heightPx,
                        templateAssetId: asset.id,
                      })
                    }
                    title={`${asset.name} · ${asset.licence}`}
                  >
                    {asset.thumbUrl || asset.previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={asset.thumbUrl || asset.previewUrl}
                        alt=""
                        className="mx-auto h-12 w-12 object-contain"
                        loading="lazy"
                      />
                    ) : (
                      <span className="flex h-12 items-center justify-center text-[10px] text-ink-500">
                        {asset.processingState}
                      </span>
                    )}
                    <span className="sr-only">{asset.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
      <p className="border-t border-line p-3 text-[11px] leading-relaxed text-ink-600">
        {t("stickerDragHint")}
      </p>
    </div>
  );
}
