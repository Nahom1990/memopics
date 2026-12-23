"use client";

import type { PhotoBookDocument } from "@photobook/document";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@photobook/ui";
import { useCallback, useEffect, useMemo, useState } from "react";

import { SpreadView } from "@/components/book-viewer/spread-view";
import { useEditorStore } from "@/components/editor/editor-store";
import {
  adaptAdminTemplateVariant,
  fetchTemplateVariantMatrix,
  generateTemplateVariants,
  patchAdminTemplateVariant,
  setAdminTemplateVariantPageLock,
  type AdminTemplateVariants,
  type AdminTemplateVersionDocument,
  type TemplateVariantMatrix,
  type TemplateVariantMatrixCell,
  type TemplateVariantStatus,
} from "@/lib/admin-template-api";

function badgeClass(status: TemplateVariantMatrixCell["status"] | TemplateVariantStatus): string {
  switch (status) {
    case "reviewed":
      return "border-emerald-300 bg-emerald-50 text-emerald-900";
    case "custom":
      return "border-violet-300 bg-violet-50 text-violet-900";
    case "locked":
      return "border-blue-300 bg-blue-50 text-blue-900";
    case "needs_review":
      return "border-amber-300 bg-amber-50 text-amber-950";
    case "unavailable":
    case "missing":
      return "border-line bg-surface-muted text-ink-600";
    case "auto":
    default:
      return "border-line bg-surface-raised text-ink-800";
  }
}

function badgeLabel(status: TemplateVariantMatrixCell["status"] | TemplateVariantStatus): string {
  if (status === "needs_review") return "needs review";
  if (status === "missing") return "missing";
  return status;
}

function StatusBadge({
  status,
  issueCount = 0,
}: {
  status: TemplateVariantMatrixCell["status"] | TemplateVariantStatus;
  issueCount?: number;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${badgeClass(status)}`}
      >
        <span aria-hidden>{status === "reviewed" ? "✓" : status === "locked" ? "🔒" : "•"}</span>
        {badgeLabel(status)}
      </span>
      {issueCount > 0 ? (
        <span className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-900">
          {issueCount} issue{issueCount === 1 ? "" : "s"}
        </span>
      ) : null}
    </span>
  );
}

function pageShape(document: PhotoBookDocument) {
  const view = useEditorStore.getState().view;
  if (view.kind === "cover") return document.cover;
  return (
    document.spreads[Math.min(Math.max(0, view.index), document.spreads.length - 1)] ??
    document.spreads[0]!
  );
}

export function TemplateVariantTools({
  templateId,
  role,
  baseSizeId,
  activeSize,
  baseDocument,
  variants,
  offerAutoAdaptedSizes,
  saveCurrent,
  onDraft,
  onSwitchSize,
  onOfferAutoAdaptedSizesChange,
}: {
  templateId: string;
  role: "designer" | "admin";
  baseSizeId: string;
  activeSize: string;
  baseDocument: PhotoBookDocument;
  variants: AdminTemplateVariants;
  offerAutoAdaptedSizes: boolean;
  saveCurrent: () => Promise<void>;
  onDraft: (draft: AdminTemplateVersionDocument, options?: { applySize?: string }) => void;
  onSwitchSize: (sizeKey: string) => void | Promise<void>;
  onOfferAutoAdaptedSizesChange?: (value: boolean) => void | Promise<void>;
}) {
  const document = useEditorStore((state) => state.document);
  const view = useEditorStore((state) => state.view);
  const pageMode = useEditorStore((state) => state.pageMode);
  const activePage = useEditorStore((state) => state.activePage);
  const [matrix, setMatrix] = useState<TemplateVariantMatrix | null>(null);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedSizes, setSelectedSizes] = useState<string[]>([]);
  const [selectedCell, setSelectedCell] = useState<{ sizeKey: string; pageKey: string } | null>(
    null,
  );

  const refreshMatrix = useCallback(async () => {
    try {
      const next = await fetchTemplateVariantMatrix(templateId);
      setMatrix(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the size variant matrix.");
    }
  }, [templateId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const next = await fetchTemplateVariantMatrix(templateId);
        if (active) setMatrix(next);
      } catch (cause) {
        if (active) {
          setError(
            cause instanceof Error ? cause.message : "Could not load the size variant matrix.",
          );
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [offerAutoAdaptedSizes, templateId, variants]);

  const currentPageKey = useMemo(() => {
    if (!document) return null;
    const spread = pageShape(document);
    const index =
      view.kind === "cover"
        ? 0
        : Math.min(Math.max(0, pageMode ? activePage : 0), Math.max(0, spread.pages.length - 1));
    const page = spread.pages[Math.min(index, spread.pages.length - 1)];
    if (!page) return null;
    const baseSpread =
      view.kind === "cover"
        ? baseDocument.cover
        : baseDocument.spreads[Math.min(Math.max(0, view.index), baseDocument.spreads.length - 1)];
    const fallback = baseSpread?.pages?.[Math.min(index, (baseSpread?.pages.length ?? 1) - 1)];
    return page.sourcePageKey ?? fallback?.sourcePageKey ?? fallback?.id ?? page.id;
  }, [activePage, baseDocument, document, pageMode, view]);

  const activeVariant = activeSize === baseSizeId ? null : (variants[activeSize] ?? null);
  const activeLocked = Boolean(
    currentPageKey && activeVariant?.pages[currentPageKey]?.adaptation === "locked",
  );
  const outdatedColumns = useMemo(
    () =>
      (matrix?.columns ?? []).filter(
        (column) =>
          column.sizeKey !== baseSizeId &&
          column.row.hasVariant &&
          (column.row.outOfDatePageKeys.length > 0 || column.row.baseChangedCount > 0),
      ),
    [baseSizeId, matrix],
  );
  const matrixColumns = matrix?.columns ?? [];
  const matrixRows = matrix?.rows ?? [];

  async function run(action: () => Promise<void>, success?: string): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await saveCurrent();
      await action();
      if (success) setNotice(success);
      await refreshMatrix();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That size variant action failed.");
    } finally {
      setBusy(false);
    }
  }

  async function generate(sizes: string[], all = false) {
    await run(async () => {
      const result = await generateTemplateVariants(templateId, all ? { all: true } : { sizes });
      onDraft(result.draft);
      const skipped = result.skipped.length
        ? ` Skipped: ${result.skipped.map((entry) => `${entry.sizeKey} (${entry.reason})`).join("; ")}.`
        : "";
      setNotice(
        `Generated ${result.generated.length} variant${result.generated.length === 1 ? "" : "s"}: ${
          result.generated.join(", ") || "none"
        }.${skipped}`,
      );
    });
  }

  async function adaptSize(sizeKey: string) {
    await run(async () => {
      const result = await adaptAdminTemplateVariant(templateId, sizeKey);
      onDraft(result.draft, { applySize: sizeKey });
    }, `Re-adapted ${sizeKey}. Locked pages were kept.`);
  }

  async function adaptPage(sizeKey: string, pageKey: string) {
    await run(async () => {
      const result = await adaptAdminTemplateVariant(templateId, sizeKey, pageKey);
      onDraft(result.draft, { applySize: sizeKey });
    }, `Re-adapted page ${pageKey} at ${sizeKey}.`);
  }

  async function markReviewed(sizeKey: string) {
    await run(async () => {
      const result = await patchAdminTemplateVariant(templateId, sizeKey, {
        status: "reviewed",
      });
      onDraft(result.draft, { applySize: sizeKey });
    }, `Marked ${sizeKey} reviewed.`);
  }

  async function setStatus(sizeKey: string, status: TemplateVariantStatus) {
    await run(async () => {
      const result = await patchAdminTemplateVariant(templateId, sizeKey, { status });
      onDraft(result.draft, { applySize: sizeKey });
    }, `Set ${sizeKey} to ${status}.`);
  }

  async function togglePageLock(sizeKey: string, pageKey: string) {
    const locked = variants[sizeKey]?.pages[pageKey]?.adaptation === "locked";
    await run(
      async () => {
        const result = await setAdminTemplateVariantPageLock(
          templateId,
          sizeKey,
          pageKey,
          locked ? "auto" : "locked",
        );
        onDraft(result.draft, { applySize: sizeKey });
      },
      `${locked ? "Unlocked" : "Locked"} page ${pageKey} at ${sizeKey}.`,
    );
  }

  async function updateOutdated() {
    const targets = outdatedColumns.map((column) => column.sizeKey);
    if (targets.length === 0) return;
    let latestDraft: AdminTemplateVersionDocument | null = null;
    await run(
      async () => {
        for (const sizeKey of targets) {
          const result = await adaptAdminTemplateVariant(templateId, sizeKey);
          latestDraft = result.draft;
          onDraft(result.draft);
        }
        if (latestDraft && activeSize !== baseSizeId && targets.includes(activeSize)) {
          onDraft(latestDraft, { applySize: activeSize });
        }
      },
      `Updated auto pages on ${targets.length} variant${targets.length === 1 ? "" : "s"}; locked pages were kept.`,
    );
  }

  async function generateSelected() {
    const sizes = selectedSizes.filter((sizeKey) => sizeKey !== baseSizeId);
    if (sizes.length === 0) return;
    await generate(sizes);
  }

  async function generateAll() {
    await generate([], true);
  }

  async function generateReady() {
    const ready = matrixColumns
      .filter(
        (column) =>
          column.sizeKey !== baseSizeId &&
          column.readyToGenerate &&
          (!column.row.hasVariant ||
            column.row.status === "missing" ||
            column.row.outOfDatePageKeys.length > 0),
      )
      .map((column) => column.sizeKey);
    if (ready.length === 0) {
      setMatrixOpen(true);
      setNotice(
        "No sizes are ready to generate automatically. Review the matrix for setup reasons.",
      );
      return;
    }
    await generate(ready);
  }

  async function setOffer(value: boolean) {
    if (!onOfferAutoAdaptedSizesChange) return;
    setBusy(true);
    setError(null);
    try {
      await onOfferAutoAdaptedSizesChange(value);
      await refreshMatrix();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the offer setting.");
    } finally {
      setBusy(false);
    }
  }

  const sizeOptions = useMemo(() => {
    const keys = new Set<string>([baseSizeId, activeSize, ...Object.keys(variants)]);
    return [...keys].sort((left, right) => left.localeCompare(right));
  }, [activeSize, baseSizeId, variants]);

  const compareDoc =
    activeSize === baseSizeId ? null : (document ?? activeVariant?.document ?? null);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-raised px-3 py-1.5">
        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-700">
          <span>Template size</span>
          <select
            aria-label="Active template size"
            value={activeSize}
            disabled={busy}
            onChange={(event) => void onSwitchSize(event.target.value)}
            className="min-h-8 rounded-md border border-line bg-surface-raised px-2 text-xs font-medium"
          >
            {sizeOptions.map((sizeKey) => (
              <option key={sizeKey} value={sizeKey}>
                {sizeKey}
                {sizeKey === baseSizeId
                  ? " (base)"
                  : variants[sizeKey]
                    ? ` · ${variants[sizeKey]!.status}`
                    : " · missing"}
              </option>
            ))}
          </select>
        </label>
        <span
          className={
            activeSize === baseSizeId
              ? "rounded-full border border-line bg-surface-muted px-2 py-0.5 text-[10px] font-semibold text-ink-700"
              : "rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-900"
          }
        >
          {activeSize === baseSizeId
            ? "Editing base size"
            : `Editing ${activeSize} variant · ${activeVariant?.status ?? "not generated"}`}
        </span>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void generateReady()}
        >
          Generate variants
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => setMatrixOpen(true)}
        >
          Size matrix
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy || activeSize === baseSizeId || !activeVariant}
          onClick={() => void adaptSize(activeSize)}
        >
          Re-adapt this size
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy || activeSize === baseSizeId || !activeVariant || !currentPageKey}
          onClick={() => currentPageKey && void adaptPage(activeSize, currentPageKey)}
        >
          Re-adapt this page
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy || activeSize === baseSizeId || !activeVariant || !currentPageKey}
          onClick={() => currentPageKey && void togglePageLock(activeSize, currentPageKey)}
        >
          {activeLocked ? "Unlock page" : "Lock page"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy || activeSize === baseSizeId || !activeVariant}
          onClick={() => void markReviewed(activeSize)}
        >
          Mark reviewed
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={activeSize === baseSizeId || !compareDoc}
          onClick={() => setCompareOpen(true)}
        >
          Compare with base
        </Button>
        {role === "admin" ? (
          <label
            className="ml-auto inline-flex items-center gap-2 rounded-md border border-line bg-surface-muted/60 px-2 py-1 text-[11px] font-medium text-ink-700"
            title="Admin-only setting. Off by default: auto-adapted variants stay hidden until reviewed. Reviewed and custom variants are always offered; unavailable variants are never offered."
          >
            <input
              type="checkbox"
              checked={offerAutoAdaptedSizes}
              disabled={busy}
              onChange={(event) => void setOffer(event.target.checked)}
              className="h-4 w-4 accent-brand-700"
            />
            Offer auto-adapted sizes
            <span className="text-[10px] font-normal text-ink-500">(admin only, default off)</span>
          </label>
        ) : null}
      </div>

      {outdatedColumns.length > 0 ? (
        <div
          role="status"
          className="border-amber-300 bg-amber-50 text-amber-950 flex flex-wrap items-center gap-2 border-b px-3 py-2 text-xs font-medium"
        >
          <span>
            {outdatedColumns.length} variant{outdatedColumns.length === 1 ? " is" : "s are"} out of
            date: {outdatedColumns.map((column) => column.sizeKey).join(", ")}.
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void updateOutdated()}
          >
            Update auto pages (keep locked pages)
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              void refreshMatrix();
              setMatrixOpen(true);
            }}
          >
            Review changes
          </Button>
          <span className="text-[11px] font-normal">
            Locked pages are never overwritten; changed locked pages are flagged “base changed,
            review”.
          </span>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="border-b border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-950"
        >
          {notice}
          <button
            type="button"
            className="ml-2 font-semibold underline"
            onClick={() => setNotice(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="border-b border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-900"
        >
          {error}
        </div>
      ) : null}

      <Dialog open={matrixOpen} onOpenChange={setMatrixOpen}>
        <DialogContent className="max-h-[88vh] w-[min(96vw,980px)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Size variant matrix</DialogTitle>
            <DialogDescription>
              Pages × sizes with status, review needs and issue counts. Select sizes to generate or
              choose a cell to re-adapt, lock or mark that variant reviewed.
            </DialogDescription>
          </DialogHeader>
          {error ? (
            <p
              role="alert"
              className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-900"
            >
              {error}
            </p>
          ) : null}
          {notice ? (
            <p
              role="status"
              className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-950"
            >
              {notice}
            </p>
          ) : null}
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy || selectedSizes.filter((size) => size !== baseSizeId).length === 0}
              onClick={() => void generateSelected()}
            >
              Generate selected
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void generateAll()}
            >
              Generate all sizes
            </Button>
            <span className="text-xs text-ink-600">{selectedSizes.length} selected</span>
            {matrix ? (
              <label className="ml-auto inline-flex items-center gap-2 text-xs text-ink-700">
                <input
                  type="checkbox"
                  checked={offerAutoAdaptedSizes}
                  disabled={role !== "admin" || busy}
                  onChange={(event) => void setOffer(event.target.checked)}
                />
                Offer auto-adapted sizes
                {role !== "admin" ? (
                  <span className="text-[10px] text-ink-500">(admin only)</span>
                ) : null}
              </label>
            ) : null}
          </div>
          {selectedCell ? (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 p-2 text-xs">
              <span className="font-semibold text-brand-950">
                Selected: {selectedCell.sizeKey} · page {selectedCell.pageKey}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || selectedCell.sizeKey === baseSizeId}
                onClick={() => void adaptPage(selectedCell.sizeKey, selectedCell.pageKey)}
              >
                Re-adapt this page
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || selectedCell.sizeKey === baseSizeId}
                onClick={() => void togglePageLock(selectedCell.sizeKey, selectedCell.pageKey)}
              >
                {variants[selectedCell.sizeKey]?.pages[selectedCell.pageKey]?.adaptation ===
                "locked"
                  ? "Unlock page"
                  : "Lock page"}
              </Button>
              <label className="inline-flex items-center gap-1 text-[11px] text-ink-700">
                Status
                <select
                  aria-label="Selected variant status"
                  value={variants[selectedCell.sizeKey]?.status ?? "auto"}
                  disabled={busy || selectedCell.sizeKey === baseSizeId}
                  onChange={(event) =>
                    void setStatus(
                      selectedCell.sizeKey,
                      event.target.value as TemplateVariantStatus,
                    )
                  }
                  className="h-8 rounded-md border border-line bg-surface-raised px-1.5 text-xs"
                >
                  <option value="auto">auto</option>
                  <option value="reviewed">reviewed</option>
                  <option value="custom">custom</option>
                  <option value="unavailable">unavailable</option>
                </select>
              </label>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || selectedCell.sizeKey === baseSizeId}
                onClick={() => void adaptSize(selectedCell.sizeKey)}
              >
                Re-adapt this size
              </Button>
            </div>
          ) : (
            <p className="mb-3 text-xs text-ink-600">
              Select a cell below to re-adapt a page, lock it or mark its variant reviewed.
            </p>
          )}
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="min-w-full border-collapse text-left text-xs">
              <caption className="sr-only">
                Template size variant matrix: pages by sizes with status badges and issue counts
              </caption>
              <thead className="bg-surface-muted/70">
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-10 min-w-48 border-b border-line bg-surface-muted/95 p-2"
                  >
                    Page
                  </th>
                  {matrixColumns.map((column) => (
                    <th
                      key={column.sizeKey}
                      scope="col"
                      className="min-w-36 border-b border-l border-line p-2 align-top"
                    >
                      <label className="flex items-center gap-1.5 font-semibold text-ink-900">
                        <input
                          type="checkbox"
                          checked={selectedSizes.includes(column.sizeKey)}
                          disabled={column.sizeKey === baseSizeId}
                          aria-label={`Select ${column.label} (${column.sizeKey})`}
                          onChange={(event) =>
                            setSelectedSizes((current) =>
                              event.target.checked
                                ? [...new Set([...current, column.sizeKey])]
                                : current.filter((size) => size !== column.sizeKey),
                            )
                          }
                        />
                        {column.label}
                      </label>
                      <p className="mt-0.5 font-mono text-[10px] font-normal text-ink-500">
                        {column.sizeKey}
                        {column.sizeKey === baseSizeId ? " · base" : ""}
                      </p>
                      <div className="mt-1.5">
                        {column.row.hasVariant ? (
                          <StatusBadge
                            status={column.row.status === "missing" ? "auto" : column.row.status}
                            issueCount={column.row.issueCount}
                          />
                        ) : (
                          <StatusBadge status="missing" />
                        )}
                      </div>
                      <p className="mt-1 text-[10px] text-ink-600">
                        {column.readyToGenerate
                          ? "ready to generate"
                          : (column.needsSetup[0] ?? "needs setup")}
                      </p>
                      {column.row.hasVariant ? (
                        <p className="mt-0.5 text-[10px] text-ink-600">
                          {column.row.lockedCount} locked · {column.row.needsReviewCount} needs
                          review · {column.row.issueCount} issue
                          {column.row.issueCount === 1 ? "" : "s"}
                          {column.row.outOfDatePageKeys.length > 0
                            ? ` · ${column.row.outOfDatePageKeys.length} out of date`
                            : ""}
                        </p>
                      ) : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixRows.map((row) => (
                  <tr key={row.pageKey} className="border-b border-line last:border-b-0">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-surface-raised p-2 font-medium text-ink-900"
                    >
                      <span className="block">{row.spreadLabel}</span>
                      <span className="block font-mono text-[10px] font-normal text-ink-500">
                        {row.pageKey}
                      </span>
                    </th>
                    {row.cells.map((cell) => {
                      const selected =
                        selectedCell?.sizeKey === cell.sizeKey &&
                        selectedCell?.pageKey === row.pageKey;
                      const column = matrixColumns.find((entry) => entry.sizeKey === cell.sizeKey);
                      const flagged =
                        cell.status === "needs_review" ||
                        cell.needsReview ||
                        cell.baseChanged ||
                        cell.issueCount > 0;
                      return (
                        <td
                          key={`${row.pageKey}:${cell.sizeKey}`}
                          className={`border-l border-line p-1.5 align-top ${
                            selected ? "bg-brand-50" : flagged ? "bg-amber-50/50" : ""
                          }`}
                        >
                          <button
                            type="button"
                            aria-pressed={selected}
                            aria-label={`${row.spreadLabel}, ${column?.label ?? cell.sizeKey}: ${badgeLabel(cell.status)}${
                              cell.issueCount ? `, ${cell.issueCount} issues` : ""
                            }${cell.baseChanged ? ", base changed, review" : ""}`}
                            disabled={cell.status === "missing"}
                            onClick={() =>
                              setSelectedCell({ sizeKey: cell.sizeKey, pageKey: row.pageKey })
                            }
                            className="flex w-full flex-col items-start gap-1 rounded p-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 disabled:cursor-default"
                          >
                            <StatusBadge status={cell.status} issueCount={cell.issueCount} />
                            {cell.baseChanged ? (
                              <span className="text-amber-950 text-[10px] font-semibold">
                                base changed, review
                              </span>
                            ) : null}
                            {cell.adaptation === "locked" ? (
                              <span className="text-[10px] text-blue-900">manual fix locked</span>
                            ) : null}
                          </button>
                          {cell.sizeKey !== baseSizeId && column?.row.hasVariant ? (
                            <div className="mt-1 flex flex-wrap gap-1">
                              <button
                                type="button"
                                className="rounded border border-line bg-surface-raised px-1 py-0.5 text-[10px] font-medium text-ink-700 hover:bg-surface-muted"
                                disabled={busy}
                                onClick={() => void togglePageLock(cell.sizeKey, row.pageKey)}
                              >
                                {cell.adaptation === "locked" ? "Unlock" : "Lock page"}
                              </button>
                              <button
                                type="button"
                                className="rounded border border-line bg-surface-raised px-1 py-0.5 text-[10px] font-medium text-ink-700 hover:bg-surface-muted"
                                disabled={busy}
                                onClick={() => void adaptPage(cell.sizeKey, row.pageKey)}
                              >
                                Re-adapt
                              </button>
                            </div>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-ink-600">
            <span className="font-semibold text-ink-800">Legend:</span>
            {(["auto", "reviewed", "custom", "locked", "needs_review", "unavailable"] as const).map(
              (status) => (
                <StatusBadge key={status} status={status} />
              ),
            )}
            <span className="rounded-full bg-red-50 px-1.5 py-0.5 font-semibold text-red-900">
              2 issues
            </span>
            {role === "admin" ? (
              <span className="ml-auto text-[10px]">
                “Offer auto-adapted sizes” is admin only and defaults off. Reviewed and custom
                variants are offered; unavailable variants are never offered.
              </span>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setMatrixOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={compareOpen} onOpenChange={setCompareOpen}>
        <DialogContent className="max-h-[88vh] w-[min(96vw,1000px)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Compare with base · {activeSize}</DialogTitle>
            <DialogDescription>
              Side by side: base size ({baseSizeId}) on the left, current variant ({activeSize}) on
              the right. Locked pages show your manual fixes.
            </DialogDescription>
          </DialogHeader>
          {compareDoc ? (
            <div className="grid gap-4 md:grid-cols-2">
              {[baseDocument, compareDoc].map((doc, sideIndex) => (
                <section key={sideIndex} className="space-y-2">
                  <h3 className="text-sm font-semibold text-ink-950">
                    {sideIndex === 0 ? `Base · ${baseSizeId}` : `Variant · ${activeSize}`}
                  </h3>
                  {[doc.cover, ...doc.spreads.slice(0, 2)].map((spread, index) => (
                    <figure key={spread.id} className="space-y-1">
                      <div className="aspect-[16/9] overflow-hidden rounded border border-line bg-cream p-1">
                        <SpreadView
                          document={doc}
                          spread={spread}
                          photoUrl={() => null}
                          showGutter={spread.kind !== "cover"}
                          quality="low"
                          className="h-full w-full"
                        />
                      </div>
                      <figcaption className="text-[10px] text-ink-500">
                        {spread.kind === "cover" ? "Cover" : `Spread ${index}`}
                      </figcaption>
                    </figure>
                  ))}
                </section>
              ))}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setCompareOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
