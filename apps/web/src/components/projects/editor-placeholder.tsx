"use client";

import { Button } from "@photobook/ui";
import { useEffect, useState } from "react";

import { ButtonLink } from "@/components/button-link";
import { useCopy } from "@/components/client-copy";
import { fetchProject, type ProjectDetail } from "@/lib/project-client";

export function EditorPlaceholder({ projectId }: { projectId: string }) {
  const t = useCopy("editor");
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchProject(projectId)
      .then((loaded) => {
        if (cancelled) return;
        setProject(loaded);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : t("loadError"));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-gutter py-16">
        <div className="h-12 w-72 animate-pulse rounded bg-surface-muted" />
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="aspect-[4/3] animate-pulse rounded-xl bg-surface-muted" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="mx-auto max-w-3xl px-gutter py-16">
        <div className="rounded-xl border border-line bg-surface-raised p-8 text-center shadow-soft">
          <p role="alert" className="text-sm text-danger">
            {error ?? t("loadError")}
          </p>
          <Button
            type="button"
            variant="secondary"
            className="mt-5"
            onClick={() => window.location.reload()}
          >
            {t("myProjects")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-gutter py-10 sm:py-16">
      <div className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
          {t("eyebrow")}
        </p>
        <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl">
          {t("title")}
        </h1>
        <p className="mt-4 text-base leading-relaxed text-ink-700">{t("body")}</p>
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href={`/projects/${projectId}/mode`} variant="secondary">
          {t("backMode")}
        </ButtonLink>
        <ButtonLink href={`/projects/${projectId}/upload`} variant="secondary">
          {t("uploadMore")}
        </ButtonLink>
        <ButtonLink href="/projects" variant="ghost">
          {t("myProjects")}
        </ButtonLink>
      </div>

      <section className="mt-12" aria-labelledby="editor-photos">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="editor-photos" className="font-serif text-2xl font-semibold text-ink-950">
            {t("photos")}
          </h2>
          <p className="text-sm text-ink-600">
            {t("photoCount", { count: project.photos.length })}
          </p>
        </div>
        {project.photos.length === 0 ? (
          <p className="mt-5 text-sm text-ink-700">{t("empty")}</p>
        ) : (
          <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {project.photos.map((photo) => (
              <li
                key={photo.id}
                className="overflow-hidden rounded-lg border border-line bg-surface-raised shadow-soft"
              >
                <div className="aspect-[4/3] bg-surface-muted">
                  {photo.thumbUrl || photo.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photo.thumbUrl ?? photo.previewUrl ?? ""}
                      alt={photo.filename}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center px-3 text-center text-xs text-ink-600">
                      {photo.filename}
                    </div>
                  )}
                </div>
                <p className="truncate px-3 py-2 text-xs text-ink-600">{photo.filename}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
