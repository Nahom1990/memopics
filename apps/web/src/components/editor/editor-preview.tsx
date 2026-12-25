"use client";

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
import { useEffect, useMemo, useState } from "react";

import { useCopy } from "@/components/client-copy";
import {
  createShareLink,
  fetchProject,
  listShareLinks,
  recordEvent,
  revokeShareLink,
  type ProjectDetail,
  type ShareLink,
} from "@/lib/project-client";

import { useEditorRuntime } from "./editor-runtime";
import { useEditorStore } from "./editor-store";

function PreviewChunkLoading() {
  const t = useCopy("editor");
  return (
    <div
      role="status"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-ink-950/80 text-sm font-semibold text-cream"
    >
      {t("previewLoading")}
    </div>
  );
}

const BookViewer = dynamic(
  () => import("@/components/book-viewer/book-viewer").then((module) => module.BookViewer),
  { ssr: false, loading: () => <PreviewChunkLoading /> },
);

function shareStatus(link: ShareLink, now: number): "active" | "expired" | "revoked" {
  if (link.revokedAt) return "revoked";
  if (new Date(link.expiresAt).getTime() <= now) return "expired";
  return "active";
}

function ShareLinks({
  project,
  open,
  onOpenChange,
}: {
  project: ProjectDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useCopy("editor");
  const [enabled, setEnabled] = useState(false);
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<ShareLink | null>(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    listShareLinks(project.id)
      .then((result) => {
        if (cancelled) return;
        setEnabled(result.enabled);
        setLinks(result.items);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : t("shareFailed"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, project.id, t]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const link = await createShareLink(project.id, 30);
      setCreated(link);
      setLinks((current) => [link, ...current]);
      recordEvent(project.id, "share_link_created", {});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("shareFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(link: ShareLink) {
    setBusy(true);
    try {
      await revokeShareLink(project.id, link.id);
      setLinks((current) =>
        current.map((entry) =>
          entry.id === link.id ? { ...entry, revokedAt: new Date().toISOString() } : entry,
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("shareFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] w-[min(94vw,560px)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("shareTitle")}</DialogTitle>
          <DialogDescription>{t("shareBody")}</DialogDescription>
        </DialogHeader>
        {!enabled ? (
          <p className="rounded-lg bg-surface-muted p-3 text-sm text-ink-600">
            {t("shareDisabled")}
          </p>
        ) : (
          <div className="space-y-3">
            {created?.url ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">
                <p className="font-semibold">{t("shareCreated")}</p>
                <div className="mt-2 flex gap-2">
                  <input
                    readOnly
                    value={created.url}
                    aria-label={t("shareLink")}
                    className="min-w-0 flex-1 rounded border border-emerald-200 bg-white px-2 py-1 text-xs"
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(created.url!);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      } catch {
                        setCopied(false);
                      }
                    }}
                  >
                    {copied ? t("copied") : t("copyLink")}
                  </Button>
                </div>
                <p className="mt-1 text-[11px] opacity-80">
                  {t("shareExpires", { date: new Date(created.expiresAt).toLocaleDateString() })}
                </p>
              </div>
            ) : null}
            {error ? (
              <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-900">
                {error}
              </p>
            ) : null}
            {loading ? (
              <p className="text-sm text-ink-600">{t("shareLoading")}</p>
            ) : links.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line bg-surface-muted p-3 text-sm text-ink-600">
                {t("shareEmpty")}
              </p>
            ) : (
              <ul className="space-y-2">
                {links.map((link) => {
                  const status = shareStatus(link, now);
                  return (
                    <li
                      key={link.id}
                      className="rounded-xl border border-line bg-surface-raised p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs text-ink-800">{link.tokenPrefix}…</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${
                            status === "active"
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-surface-muted text-ink-600"
                          }`}
                        >
                          {t(`shareStatus_${status}`)}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-ink-600">
                        {t("shareMeta", {
                          views: link.viewCount,
                          date: new Date(link.expiresAt).toLocaleDateString(),
                        })}
                      </p>
                      {status === "active" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void revoke(link)}
                          className="mt-2 text-[11px] font-semibold text-red-700 underline-offset-2 hover:underline disabled:opacity-50"
                        >
                          {t("revokeLink")}
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t("close")}
          </Button>
          {enabled ? (
            <Button type="button" disabled={busy} onClick={() => void create()}>
              {t("createShareLink")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditorPreview({
  project,
  open,
  onOpenChange,
}: {
  project: ProjectDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useCopy("editor");
  const runtime = useEditorRuntime();
  const production = runtime.mode === "production";
  const document = useEditorStore((state) => state.document);
  const [shareOpen, setShareOpen] = useState(false);
  const photos = useMemo(
    () =>
      Object.fromEntries(
        project.photos.map((photo) => [photo.id, photo.previewUrl ?? photo.thumbUrl ?? null]),
      ),
    [project.photos],
  );

  useEffect(() => {
    if (!open || !document || production) return;
    recordEvent(project.id, "preview_opened", {
      pageCount: document.spreads.reduce((sum, spread) => sum + spread.pages.length, 0),
    });
  }, [open, production, project.id, document]);

  if (!open || !document) return null;
  return (
    <>
      <BookViewer
        document={document}
        photos={photos}
        title={project.title}
        onClose={() => onOpenChange(false)}
        refreshPhoto={async (photoId) => {
          if (production) {
            const photo = project.photos.find((entry) => entry.id === photoId);
            return photo?.previewUrl ?? photo?.thumbUrl ?? null;
          }
          const fresh = await fetchProject(project.id);
          const photo = fresh.photos.find((entry) => entry.id === photoId);
          return photo?.previewUrl ?? photo?.thumbUrl ?? null;
        }}
        actions={
          production ? undefined : (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8"
              onClick={() => setShareOpen(true)}
            >
              {t("share")}
            </Button>
          )
        }
      />
      {production ? null : (
        <ShareLinks project={project} open={shareOpen} onOpenChange={setShareOpen} />
      )}
    </>
  );
}
