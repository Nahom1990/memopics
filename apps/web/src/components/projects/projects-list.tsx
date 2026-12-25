"use client";

import { Button } from "@photobook/ui";
import { useEffect, useState } from "react";

import { ButtonLink } from "@/components/button-link";
import { useCopy } from "@/components/client-copy";
import {
  deleteProject,
  listProjects,
  retryProjectDuplication,
  type ProjectSummary,
} from "@/lib/project-client";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-ET", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

export function ProjectsList({ minimum }: { minimum: number }) {
  const t = useCopy("projects");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listProjects()
      .then((items) => {
        if (!cancelled) {
          setProjects(items);
          setLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : t("loadError"));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  const hasDuplicating = projects.some((project) => project.duplicateState === "duplicating");
  useEffect(() => {
    if (!hasDuplicating) return;
    const timer = window.setTimeout(() => setRefresh((value) => value + 1), 2000);
    return () => window.clearTimeout(timer);
  }, [hasDuplicating, refresh]);

  async function retryDuplicate(project: ProjectSummary) {
    setDeleting(project.id);
    setError(null);
    try {
      await retryProjectDuplication(project.id);
      setProjects((current) =>
        current.map((entry) =>
          entry.id === project.id
            ? {
                ...entry,
                duplicateState: "duplicating",
                duplicateProgress: 0,
                duplicateError: null,
              }
            : entry,
        ),
      );
      setRefresh((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("deleteError"));
    } finally {
      setDeleting(null);
    }
  }

  async function remove(project: ProjectSummary) {
    if (!window.confirm(t("deleteConfirm", { title: project.title }))) return;
    setDeleting(project.id);
    setError(null);
    try {
      await deleteProject(project.id);
      setProjects((current) => current.filter((entry) => entry.id !== project.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("deleteError"));
    } finally {
      setDeleting(null);
    }
  }

  if (loading) {
    return (
      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="h-56 animate-pulse rounded-xl bg-surface-muted" />
        ))}
      </div>
    );
  }

  if (error && projects.length === 0) {
    return (
      <div className="mt-10 rounded-xl border border-line bg-surface-raised p-8 text-center shadow-soft">
        <p role="alert" className="text-sm text-danger">
          {error}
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
    );
  }

  if (projects.length === 0) {
    return (
      <div className="mt-10 rounded-2xl border border-line bg-surface-raised px-6 py-14 text-center shadow-soft sm:px-10">
        <p className="font-serif text-3xl font-semibold text-ink-950">{t("emptyTitle")}</p>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-700">
          {t("emptyBody")}
        </p>
        <ButtonLink href="/#templates" className="mt-6">
          {t("emptyAction")}
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="mt-10">
      {error ? (
        <p
          role="alert"
          className="mb-4 rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
        >
          {error}
        </p>
      ) : null}
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((project) => {
          const duplicateState = project.duplicateState ?? "ready";
          const isDuplicating = duplicateState === "duplicating";
          const isFailed = duplicateState === "failed";
          const ready = project.readyCount >= minimum;
          const resumeHref = ready
            ? `/projects/${project.id}/mode`
            : `/projects/${project.id}/upload`;
          const image = project.thumbnailUrl ?? project.template?.coverImageUrl ?? null;
          return (
            <li
              key={project.id}
              className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface-raised shadow-soft"
            >
              <div className="relative aspect-[4/3] bg-paper">
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={image} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <div className="flex h-full items-center justify-center bg-surface-muted px-4 text-center font-serif text-lg text-ink-600">
                    {project.template?.name ?? project.title}
                  </div>
                )}
                <span className="absolute left-3 top-3 rounded-full bg-surface-raised/95 px-2.5 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-ink-700 shadow-soft">
                  {isDuplicating
                    ? t("duplicating")
                    : isFailed
                      ? t("duplicateFailed")
                      : project.orderLocked
                        ? "Ordered"
                        : t("draft")}
                </span>
              </div>
              <div className="flex flex-1 flex-col p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">
                  {project.template?.name ?? t("template")}
                </p>
                <h2 className="mt-1 font-serif text-xl font-semibold leading-tight text-ink-950">
                  {project.title}
                </h2>
                <dl className="mt-3 space-y-1 text-xs text-ink-600">
                  <div className="flex justify-between gap-3">
                    <dt>{t("photos")}</dt>
                    <dd className="font-medium text-ink-800">
                      {t("photoCount", { count: project.photoCount })}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>{t("lastEdited")}</dt>
                    <dd className="font-medium text-ink-800">{formatDate(project.lastEditedAt)}</dd>
                  </div>
                </dl>
                {isDuplicating ? (
                  <div className="mt-3" aria-live="polite">
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className="h-full rounded-full bg-brand-700 transition-[width]"
                        style={{
                          width: `${project.duplicateTotal ? Math.min(100, Math.round(((project.duplicateProgress ?? 0) / project.duplicateTotal) * 100)) : 5}%`,
                        }}
                      />
                    </div>
                    <p className="mt-2 text-xs font-medium text-ink-800">
                      {t("duplicatingProgress", {
                        done: project.duplicateProgress ?? 0,
                        total: project.duplicateTotal ?? 0,
                      })}
                    </p>
                    <p className="mt-1 text-xs text-ink-600">{t("duplicatingHint")}</p>
                  </div>
                ) : isFailed ? (
                  <p role="alert" className="mt-3 text-xs text-danger">
                    {t("duplicateFailedHint")}
                  </p>
                ) : null}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
                  {isDuplicating ? (
                    <Button type="button" size="sm" disabled>
                      {t("duplicating")}
                    </Button>
                  ) : isFailed ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void retryDuplicate(project)}
                      disabled={deleting === project.id}
                    >
                      {deleting === project.id ? t("deletingDuplicate") : t("retryDuplicate")}
                    </Button>
                  ) : (
                    <ButtonLink href={resumeHref} size="sm">
                      {ready ? t("chooseMode") : t("resume")}
                    </ButtonLink>
                  )}
                  {project.orderLocked && !isDuplicating && !isFailed ? (
                    project.orderCode ? (
                      <ButtonLink
                        href={`/orders/${project.orderCode}/confirmation`}
                        size="sm"
                        variant="secondary"
                      >
                        View order
                      </ButtonLink>
                    ) : null
                  ) : null}
                  {!isDuplicating ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void remove(project)}
                      disabled={deleting === project.id}
                      aria-label={t("deleteLabel", { title: project.title })}
                    >
                      {deleting === project.id ? t("deleting") : t("delete")}
                    </Button>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
