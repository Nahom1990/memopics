"use client";

import { Button } from "@photobook/ui";
import { useEffect, useState } from "react";

import { ButtonLink } from "@/components/button-link";
import { useCopy } from "@/components/client-copy";
import { fetchProject, fetchProjectConfig, type ProjectDetail } from "@/lib/project-client";

export function ModeChoice({ projectId, minimum }: { projectId: string; minimum: number }) {
  const t = useCopy("mode");
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [smartEnabled, setSmartEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchProject(projectId), fetchProjectConfig().catch(() => null)])
      .then(([loaded, config]) => {
        if (cancelled) return;
        setProject(loaded);
        setSmartEnabled(Boolean(config?.features.smart_creation));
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
      <div className="mx-auto max-w-5xl px-gutter py-16">
        <div className="h-12 w-72 animate-pulse rounded bg-surface-muted" />
        <div className="mt-10 grid gap-5 md:grid-cols-2">
          <div className="h-64 animate-pulse rounded-xl bg-surface-muted" />
          <div className="h-64 animate-pulse rounded-xl bg-surface-muted" />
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
            {t("retry")}
          </Button>
        </div>
      </div>
    );
  }

  const ready = project.readyCount + project.warningCount;
  if (ready < minimum) {
    return (
      <div className="mx-auto max-w-3xl px-gutter py-16">
        <div className="rounded-2xl border border-line bg-surface-raised p-8 text-center shadow-soft">
          <h1 className="font-serif text-3xl font-semibold text-ink-950">{t("notReadyTitle")}</h1>
          <p className="mx-auto mt-3 max-w-prose text-sm leading-relaxed text-ink-700">
            {t("notReadyBody", { minimum, count: ready })}
          </p>
          <ButtonLink href={`/projects/${projectId}/upload`} className="mt-6">
            {t("backPhotos")}
          </ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-gutter py-10 sm:py-16">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
          {t("eyebrow")}
        </p>
        <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl">
          {t("title")}
        </h1>
        <p className="mt-4 text-base leading-relaxed text-ink-700">{t("body")}</p>
      </div>

      <div className="mt-10 grid gap-5 md:grid-cols-2">
        <article className="flex flex-col rounded-2xl border border-line bg-surface-raised p-6 shadow-book sm:p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 font-serif text-xl font-semibold text-brand-800">
            1
          </div>
          <h2 className="mt-5 font-serif text-2xl font-semibold text-ink-950">
            {t("manualTitle")}
          </h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-700">{t("manualBody")}</p>
          <ButtonLink href={`/projects/${projectId}/editor`} size="lg" className="mt-6 w-full">
            {t("manualCta")}
          </ButtonLink>
        </article>

        <article className="relative flex flex-col overflow-hidden rounded-2xl border border-line bg-surface-muted p-6 shadow-soft sm:p-8">
          <span className="absolute right-5 top-5 rounded-full bg-surface-raised px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-ink-700 shadow-soft">
            {t("comingSoon")}
          </span>
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sage font-serif text-xl font-semibold text-moss">
            2
          </div>
          <h2 className="mt-5 font-serif text-2xl font-semibold text-ink-950">{t("smartTitle")}</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-700">{t("smartBody")}</p>
          <Button type="button" size="lg" variant="secondary" className="mt-6 w-full" disabled>
            {t("comingSoon")}
          </Button>
          <p className="mt-3 text-xs leading-relaxed text-ink-700">
            {smartEnabled ? t("smartBody") : t("smartDisabled")}
          </p>
        </article>
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href={`/projects/${projectId}/upload`} variant="ghost">
          {t("backPhotos")}
        </ButtonLink>
        <ButtonLink href="/projects" variant="ghost">
          {t("myProjects")}
        </ButtonLink>
      </div>
    </div>
  );
}
