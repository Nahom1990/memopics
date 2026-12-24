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
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { useCopy } from "@/components/client-copy";
import {
  recordEvent,
  runPreflight,
  type PreflightIssue,
  type PreflightResult,
} from "@/lib/project-client";
import type { ProjectDetail } from "@/lib/project-client";

import { CheckCircleIcon } from "./editor-icons";
import { useEditorStore } from "./editor-store";

const severityOrder = ["critical", "warning", "info"] as const;

function severityTone(severity: PreflightIssue["severity"]): string {
  if (severity === "critical") return "border-red-200 bg-red-50 text-red-950";
  if (severity === "warning") return "border-amber-200 bg-amber-50 text-amber-950";
  return "border-sky-200 bg-sky-50 text-sky-950";
}

function severityBadge(severity: PreflightIssue["severity"]): string {
  if (severity === "critical") return "bg-red-700 text-white";
  if (severity === "warning") return "bg-amber-600 text-white";
  return "bg-sky-600 text-white";
}

export function EditorPreflight({
  project,
  open,
  onOpenChange,
}: {
  project: ProjectDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useCopy("editor");
  const router = useRouter();
  const document = useEditorStore((state) => state.document);
  const saveStatus = useEditorStore((state) => state.saveStatus);
  const dirty = useEditorStore((state) => Boolean(state.history?.isDirty));
  const requestSave = useEditorStore((state) => state.requestSave);
  const [checkoutPending, setCheckoutPending] = useState(false);
  const setView = useEditorStore((state) => state.setView);
  const setPageMode = useEditorStore((state) => state.setPageMode);
  const setActivePage = useEditorStore((state) => state.setActivePage);
  const select = useEditorStore((state) => state.select);
  const setNotice = useEditorStore((state) => state.setNotice);
  const sizeReview = useEditorStore((state) => state.sizeChangeReview);
  const [result, setResult] = useState<PreflightResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [nonce, setNonce] = useState(0);
  const reported = useRef(false);
  const previousIssues = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      reported.current = false;
      return;
    }
    if (!document) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    const timer = setTimeout(() => {
      runPreflight(project.id, document)
        .then((next) => {
          if (cancelled) return;
          setResult(next);
          setError(null);
          if (previousIssues.current !== null && previousIssues.current > next.issues.length) {
            recordEvent(project.id, "preflight_fixed", { fixed: true });
          }
          previousIssues.current = next.issues.length;
          if (!reported.current) {
            reported.current = true;
            recordEvent(project.id, "preflight_shown", {
              pageCount: document.spreads.reduce((sum, spread) => sum + spread.pages.length, 0),
            });
          }
        })
        .catch((cause: unknown) => {
          if (cancelled) return;
          setError(cause instanceof Error ? cause.message : t("preflightFailed"));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 550);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, document, project.id, nonce, t]);

  const grouped = useMemo(() => {
    const map: Record<PreflightIssue["severity"], PreflightIssue[]> = {
      critical: [],
      warning: [],
      info: [],
    };
    for (const issue of result?.issues ?? []) map[issue.severity].push(issue);
    return map;
  }, [result]);

  const criticalCount = grouped.critical.length;
  const warningCount = grouped.warning.length;
  const blocked = criticalCount > 0;
  const needsAcknowledgement = warningCount > 0 && !acknowledged;
  const warningIds = useMemo(() => grouped.warning.map((issue) => issue.id), [grouped]);
  const canCheckout = Boolean(result) && !loading && !blocked && !needsAcknowledgement;

  useEffect(() => {
    if (!checkoutPending) return;
    if (saveStatus === "saved" && !dirty) {
      onOpenChange(false);
      router.push(`/checkout/${project.id}`);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear pending after navigation starts
      setCheckoutPending(false);
    }
  }, [checkoutPending, dirty, onOpenChange, project.id, router, saveStatus]);

  function goToCheckout() {
    if (!canCheckout) return;
    try {
      window.sessionStorage.setItem(`luma-order-ack:${project.id}`, JSON.stringify(warningIds));
    } catch {
      // Storage may be unavailable; the server still re-runs pre-flight.
    }
    setCheckoutPending(true);
    requestSave();
  }

  function jump(issue: PreflightIssue) {
    if (!document || !issue.spreadId) return;
    if (issue.spreadId === document.cover.id) {
      setView({ kind: "cover" });
    } else {
      const index = document.spreads.findIndex((spread) => spread.id === issue.spreadId);
      if (index >= 0) setView({ kind: "interior", index });
    }
    if (issue.pageIndex !== undefined) {
      setPageMode(true);
      setActivePage(issue.pageIndex);
    } else {
      setPageMode(false);
    }
    if (issue.elementId) select(issue.elementId);
    else if (issue.fixable) setNotice(issue.remedy);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] w-[min(94vw,640px)] overflow-hidden">
        <DialogHeader>
          <DialogTitle>{t("preflightTitle")}</DialogTitle>
          <DialogDescription>{t("preflightBody")}</DialogDescription>
        </DialogHeader>

        <div className="max-h-[58vh] space-y-4 overflow-y-auto pr-1">
          {sizeReview ? (
            <section
              aria-label="Size change review"
              className="border-amber-300 bg-amber-50 text-amber-950 rounded-xl border p-3 text-xs"
            >
              <p className="font-semibold">
                Size changed from {sizeReview.fromLabel} to {sizeReview.toLabel}
              </p>
              <p className="text-amber-900 mt-1">{sizeReview.summary}</p>
              {sizeReview.flaggedPages.length > 0 ? (
                <div className="mt-2">
                  <p className="font-semibold">Pages flagged “needs review”</p>
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {sizeReview.flaggedPages.map((entry) => (
                      <li key={`${entry.pageKey}:${entry.spreadId ?? "none"}`}>
                        <button
                          type="button"
                          className="border-amber-300 text-amber-950 hover:bg-amber-100 rounded-md border bg-white px-2 py-1 text-[11px] font-medium"
                          onClick={() => {
                            if (!document || !entry.spreadId) return;
                            if (entry.spreadId === document.cover.id) {
                              setView({ kind: "cover" });
                            } else {
                              const index = document.spreads.findIndex(
                                (spread) => spread.id === entry.spreadId,
                              );
                              if (index >= 0) setView({ kind: "interior", index });
                            }
                            if (entry.pageIndex !== undefined) {
                              setPageMode(true);
                              setActivePage(entry.pageIndex);
                            }
                            onOpenChange(false);
                          }}
                        >
                          {entry.label} · needs review
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-amber-900 mt-1 text-[11px]">No pages were flagged.</p>
              )}
            </section>
          ) : null}
          {loading && !result ? (
            <p className="rounded-lg bg-surface-muted p-3 text-sm text-ink-600">
              {t("preflightChecking")}
            </p>
          ) : null}
          {error ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
              {error}
            </p>
          ) : null}
          {!loading && result && result.issues.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
              <p className="flex items-center gap-2 font-semibold">
                <CheckCircleIcon className="h-5 w-5" />
                {t("preflightClear")}
              </p>
              <p className="mt-1 text-sm">{t("preflightClearBody")}</p>
            </div>
          ) : null}
          {severityOrder.map((severity) => {
            const issues = grouped[severity];
            if (issues.length === 0) return null;
            return (
              <section key={severity} className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-500">
                  {t(`severity_${severity}`, { count: issues.length })}
                </h3>
                {issues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`rounded-xl border p-3 ${severityTone(issue.severity)}`}
                  >
                    <div className="flex items-start gap-2">
                      <span
                        className={`mt-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] ${severityBadge(
                          issue.severity,
                        )}`}
                      >
                        {severity}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{issue.message}</p>
                        <p className="mt-1 text-xs leading-relaxed opacity-85">{issue.remedy}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => jump(issue)}
                        className="shrink-0 rounded-full bg-ink-950 px-2.5 py-1 text-[11px] font-semibold text-cream"
                      >
                        {t("preflightJump")}
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            );
          })}
        </div>

        <DialogFooter className="flex-col items-stretch gap-2 border-t border-line pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-ink-600">
            {blocked
              ? t("preflightBlocked", { count: criticalCount })
              : needsAcknowledgement
                ? t("preflightNeedsAck", { count: warningCount })
                : t("preflightReady")}
            {warningCount > 0 ? (
              <label className="mt-2 flex items-start gap-2 text-[11px] text-ink-700">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(event) => setAcknowledged(event.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-brand-700"
                />
                <span>{t("orderAnywayAck")}</span>
              </label>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {saveStatus === "error" ? (
              <span className="text-xs text-danger">{t("saveError")}</span>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              onClick={() => setNonce((value) => value + 1)}
            >
              {t("preflightRecheck")}
            </Button>
            <Button
              type="button"
              disabled={!canCheckout || checkoutPending}
              onClick={goToCheckout}
              title={project.orderLocked ? t("orderReadOnly") : undefined}
            >
              {checkoutPending ? t("saving") : t("order")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
