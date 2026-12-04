"use client";

import Link from "next/link";

import { useCopy } from "@/components/client-copy";
import type { ProjectDetail } from "@/lib/project-client";
import type { Spread } from "@photobook/document";

import { ArrowLeftIcon, PageIcon } from "./editor-icons";
import { useEditorStore } from "./editor-store";

function firstPhotoIds(spread: Spread): string[] {
  return spread.elements
    .filter((element) => element.type === "photo-frame" && element.photoId)
    .map((element) => (element.type === "photo-frame" ? element.photoId : null))
    .filter((id): id is string => Boolean(id));
}

export function PhoneEditorNotice({ project }: { project: ProjectDetail }) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const photoUrls = new Map(
    project.photos.map((photo) => [photo.id, photo.thumbUrl ?? photo.previewUrl]),
  );

  const spreads = document ? [document.cover, ...document.spreads] : [];

  return (
    <div className="fixed inset-0 z-[100] flex flex-col overflow-y-auto bg-surface-warm text-ink-950">
      <header className="flex items-center gap-3 border-b border-line bg-surface-raised px-4 py-3">
        <Link
          href={`/projects/${project.id}/mode`}
          className="inline-flex h-10 w-10 items-center justify-center rounded-md text-ink-800 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          aria-label={t("backToMode")}
        >
          <ArrowLeftIcon className="h-5 w-5" />
        </Link>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brand-700">
            Luma
          </p>
          <p className="truncate font-serif text-base font-semibold">{project.title}</p>
        </div>
      </header>

      <main className="flex flex-1 flex-col items-center px-5 py-8">
        <div className="w-full max-w-sm rounded-2xl border border-line bg-surface-raised p-5 text-center shadow-book">
          <div className="relative mx-auto flex h-24 w-36 items-center justify-center rounded-xl bg-sage text-moss">
            <span className="absolute -left-2 top-4 h-20 w-10 rounded-lg border border-moss/20 bg-surface-raised shadow-soft" />
            <span className="relative flex h-16 w-24 items-center justify-center rounded-md border border-moss/25 bg-paper shadow-soft">
              <PageIcon className="h-7 w-7" />
            </span>
            <span className="absolute -right-2 top-8 h-16 w-8 rounded-lg border border-moss/20 bg-surface-raised shadow-soft" />
          </div>
          <h1 className="mt-5 font-serif text-2xl font-semibold leading-tight">
            {t("phoneTitle")}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-700">{t("phoneBody")}</p>
          <div className="mt-5 flex flex-col gap-2">
            <Link
              href={`/projects/${project.id}/mode`}
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {t("backToMode")}
            </Link>
            <Link
              href="/projects"
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-surface-raised px-4 text-sm font-medium text-ink-900 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {t("myProjects")}
            </Link>
          </div>
        </div>

        <section className="mt-7 w-full max-w-sm" aria-labelledby="phone-page-browser">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="phone-page-browser" className="font-serif text-lg font-semibold">
              {t("phoneReadOnly")}
            </h2>
            <span className="text-[11px] text-ink-500">
              {t("pageCount", { count: document?.product.pageCount ?? 0 })}
            </span>
          </div>
          <div className="mt-3 flex gap-2 overflow-x-auto pb-2">
            {spreads.map((spread, index) => {
              const photos = [...new Set(firstPhotoIds(spread))].slice(0, 2);
              return (
                <div
                  key={spread.id}
                  className="w-28 shrink-0 rounded-lg border border-line bg-surface-raised p-1.5 shadow-soft"
                >
                  <div className="flex aspect-[1.45/1] overflow-hidden rounded border border-line bg-cream">
                    {photos.length > 0 ? (
                      photos.map((photoId) => {
                        const url = photoUrls.get(photoId);
                        return (
                          <div
                            key={photoId}
                            className="min-w-0 flex-1 border-r border-line last:border-r-0"
                          >
                            {url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={url} alt="" className="h-full w-full object-cover" />
                            ) : null}
                          </div>
                        );
                      })
                    ) : (
                      <span className="flex w-full items-center justify-center text-[10px] text-ink-500">
                        {t("blank")}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-center text-[10px] font-medium text-ink-700">
                    {index === 0 ? t("cover") : `${t("spreadLabel")} ${index}`}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
