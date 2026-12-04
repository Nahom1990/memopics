"use client";

import { Button } from "@photobook/ui";
import Link from "next/link";
import { useMemo } from "react";

import { useCopy } from "@/components/client-copy";
import type { ProjectDetail } from "@/lib/project-client";

import {
  ImagesIcon,
  LayoutIcon,
  PaletteIcon,
  PlusIcon,
  StickerIcon,
  TemplateIcon,
} from "./editor-icons";
import { useEditorStore, type EditorPanel } from "./editor-store";

const tabs: Array<{ id: EditorPanel; label: string; icon: typeof ImagesIcon }> = [
  { id: "images", label: "images", icon: ImagesIcon },
  { id: "templates", label: "templates", icon: TemplateIcon },
  { id: "layouts", label: "layouts", icon: LayoutIcon },
  { id: "backgrounds", label: "backgrounds", icon: PaletteIcon },
  { id: "stickers", label: "stickers", icon: StickerIcon },
];

export function EditorLeftRail({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const panel = useEditorStore((state) => state.panel);
  const setPanel = useEditorStore((state) => state.setPanel);

  return (
    <aside
      className="flex min-h-0 border-r border-line bg-surface-raised"
      aria-label={t("tabsLabel")}
    >
      <div
        role="tablist"
        aria-label={t("tabsLabel")}
        aria-orientation="vertical"
        className="flex w-16 shrink-0 flex-col gap-1 border-r border-line bg-surface-muted/60 p-1.5 lg:w-20"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const selected = panel === tab.id;
          return (
            <button
              key={tab.id}
              id={`editor-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`editor-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                selected
                  ? "bg-brand-700 text-white shadow-soft"
                  : "text-ink-600 hover:bg-surface-raised hover:text-ink-950"
              }`}
              onClick={() => setPanel(tab.id)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                const index = tabs.findIndex((entry) => entry.id === tab.id);
                const next =
                  event.key === "ArrowDown"
                    ? (index + 1) % tabs.length
                    : (index - 1 + tabs.length) % tabs.length;
                const target = tabs[next];
                if (target) {
                  setPanel(target.id);
                  document.getElementById(`editor-tab-${target.id}`)?.focus();
                }
              }}
            >
              <Icon className="h-5 w-5" />
              <span className="hidden leading-tight lg:block">{t(tab.label)}</span>
            </button>
          );
        })}
      </div>

      <section
        id={`editor-panel-${panel}`}
        role="tabpanel"
        aria-labelledby={`editor-tab-${panel}`}
        className="flex min-h-0 w-56 flex-col sm:w-64 lg:w-72"
      >
        {panel === "images" ? <ImagesPanel project={project} /> : <ComingSoonPanel panel={panel} />}
      </section>
    </aside>
  );
}

function ImagesPanel({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const addPhoto = useEditorStore((state) => state.addPhoto);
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

  const photos = project.photos.filter((photo) => photo.state !== "failed");
  const usedPhotos = photos.filter((photo) => (usage.get(photo.id) ?? 0) > 0).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-serif text-lg font-semibold text-ink-950">{t("imagesTitle")}</h2>
          <p className="text-[11px] font-medium text-ink-500">
            {t("usedCount", { used: usedPhotos, all: photos.length })}
          </p>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-ink-600">{t("tapToAdd")}</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {photos.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
            {t("noPhotos")}
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-2">
            {photos.map((photo) => {
              const count = usage.get(photo.id) ?? 0;
              return (
                <li key={photo.id}>
                  <button
                    type="button"
                    className="group relative block w-full overflow-hidden rounded-lg border border-line bg-surface-muted text-left shadow-soft transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                    onClick={() => addPhoto(photo.id)}
                    title={
                      count > 0 ? t("timesUsed", { count }) : (photo.filename ?? "Place photo")
                    }
                  >
                    <span className="block aspect-square">
                      {photo.thumbUrl || photo.previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={photo.thumbUrl ?? photo.previewUrl ?? ""}
                          alt=""
                          className="h-full w-full object-cover"
                          loading="lazy"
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
                    <span className="sr-only">{photo.filename}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-2 border-t border-line p-3">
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
      </div>
    </div>
  );
}

function ComingSoonPanel({ panel }: { panel: EditorPanel }) {
  const t = useCopy("editor");
  const copy =
    panel === "templates"
      ? t("templatesSoon")
      : panel === "layouts"
        ? t("layoutsSoon")
        : panel === "backgrounds"
          ? t("backgroundsSoon")
          : t("stickersSoon");
  const Icon =
    panel === "templates"
      ? TemplateIcon
      : panel === "layouts"
        ? LayoutIcon
        : panel === "backgrounds"
          ? PaletteIcon
          : StickerIcon;
  return (
    <div className="flex flex-1 flex-col p-4">
      <h2 className="font-serif text-lg font-semibold text-ink-950">{t(panel)}</h2>
      <div className="mt-6 rounded-xl border border-dashed border-line bg-surface-muted p-5 text-center">
        <Icon className="mx-auto h-8 w-8 text-brand-700" />
        <p className="mt-3 text-sm leading-relaxed text-ink-700">{copy}</p>
        <p className="mt-2 text-[11px] uppercase tracking-[0.14em] text-ink-500">
          {t("panelHint")}
        </p>
      </div>
    </div>
  );
}
