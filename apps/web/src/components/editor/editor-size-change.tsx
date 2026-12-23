"use client";

import { createId, frameDpi, type PhotoBookDocument } from "@photobook/document";
import {
  coverWrapMm,
  getProductRules,
  type ProductConfig,
  type ProductRules,
} from "@photobook/projects";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@photobook/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useCopy } from "@/components/client-copy";
import { formatMoney } from "@/lib/price";
import {
  changeProjectSize,
  fetchProjectSizeChangeContext,
  fetchProjectSizeOptions,
  type ProjectDetail,
  type ProjectSizeChangeResult,
  type ProjectSizeOption,
  type ProjectSizeOptions,
} from "@/lib/project-client";
import { runSizeChangeOnClient, type SizeChangeProgress } from "@/lib/size-change-client";
import { useQuoteEstimate } from "@/lib/use-quote-estimate";

import { useEditorStore, type SizeChangeReviewState } from "./editor-store";

interface DpiWarningPreview {
  elementId: string;
  photoId: string;
  filename: string;
  dpi: number;
  status: "caution" | "low";
}

function evaluateDpiWarnings(
  document: PhotoBookDocument,
  project: ProjectDetail,
  rules: ProductRules,
): { red: number; amber: number; warnings: DpiWarningPreview[] } {
  const photos = new Map(project.photos.map((photo) => [photo.id, photo]));
  const warnings: DpiWarningPreview[] = [];
  for (const spread of [document.cover, ...document.spreads]) {
    for (const element of spread.elements) {
      if (element.type !== "photo-frame" || !element.photoId) continue;
      const photo = photos.get(element.photoId);
      if (!photo?.width || !photo.height) continue;
      const result = frameDpi({
        widthPx: photo.width,
        heightPx: photo.height,
        frameWidthMm: element.w,
        frameHeightMm: element.h,
        crop: element.crop,
        good: rules.dpi.good,
        caution: rules.dpi.caution,
      });
      if (result.status === "low" || result.status === "caution") {
        warnings.push({
          elementId: element.id,
          photoId: photo.id,
          filename: photo.filename,
          dpi: result.dpi,
          status: result.status,
        });
      }
    }
  }
  warnings.sort((left, right) => left.dpi - right.dpi);
  return {
    red: warnings.filter((entry) => entry.status === "low").length,
    amber: warnings.filter((entry) => entry.status === "caution").length,
    warnings,
  };
}

function flaggedPagesFor(
  document: PhotoBookDocument,
  flaggedPageKeys: string[],
): SizeChangeReviewState["flaggedPages"] {
  if (flaggedPageKeys.length === 0) return [];
  const flagged = new Set(flaggedPageKeys);
  const result: SizeChangeReviewState["flaggedPages"] = [];
  let matched = 0;
  const spreads = [document.cover, ...document.spreads];
  spreads.forEach((spread, spreadIndex) => {
    const used = new Set<string>();
    spread.pages.forEach((page, pageIndex) => {
      let key = page.sourcePageKey ?? page.id;
      let suffix = 2;
      while (used.has(key)) {
        key = `${page.sourcePageKey ?? page.id}#${suffix}`;
        suffix += 1;
      }
      used.add(key);
      if (!flagged.has(key)) return;
      matched += 1;
      const label =
        spread.kind === "cover"
          ? "Cover"
          : `Spread ${spreadIndex}${spread.pages.length > 1 ? ` · page ${pageIndex + 1}` : ""}${
              page.label ? ` (${page.label})` : ""
            }`;
      result.push({
        pageKey: key,
        label,
        spreadId: spread.id,
        ...(spread.kind === "cover" ? { pageIndex: 0 } : { pageIndex }),
      });
    });
  });
  if (matched < flaggedPageKeys.length) {
    const seen = new Set(result.map((entry) => entry.pageKey));
    for (const key of flaggedPageKeys) {
      if (seen.has(key)) continue;
      result.push({ pageKey: key, label: `Page ${key}`, spreadId: null });
    }
  }
  return result;
}

function reviewSummary(payload: ProjectSizeChangeResult["sizeChange"]): string {
  const mode =
    payload.mode === "template-variant" ? "Template variant mapping" : "Geometric adaptation";
  const tier = payload.tier ? ` · ${payload.tier} tier` : "";
  const flagged = payload.flaggedPageKeys.length || payload.flaggedPages;
  return `${mode}${tier} · ${payload.mappedTemplateElements} template element${
    payload.mappedTemplateElements === 1 ? "" : "s"
  } and ${payload.mappedCustomerElements} customer element${
    payload.mappedCustomerElements === 1 ? "" : "s"
  } carried over${flagged > 0 ? ` · ${flagged} page${flagged === 1 ? "" : "s"} need review` : ""}.`;
}

function formatMm(value: number): string {
  return `${Math.round(value)} mm`;
}

function orientationLabel(orientation: ProjectSizeOption["orientation"]): string {
  if (orientation === "landscape") return "Landscape";
  if (orientation === "square") return "Square";
  return "Portrait";
}

export function EditorSizeChangeDialog({
  project,
  open,
  onOpenChange,
  flushSave,
  getBaseRevision,
  onApplied,
}: {
  project: ProjectDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  flushSave: () => Promise<boolean>;
  getBaseRevision: () => number;
  onApplied: (result: ProjectSizeChangeResult) => void;
}) {
  const t = useCopy("editor");
  const document = useEditorStore((state) => state.document);
  const replaceDocument = useEditorStore((state) => state.replaceDocument);
  const markSavedDocument = useEditorStore((state) => state.markSavedDocument);
  const setSizeChangeReview = useEditorStore((state) => state.setSizeChangeReview);
  const setSizeDialogOpen = useEditorStore((state) => state.setSizeDialogOpen);
  const rules = useMemo(() => getProductRules(), []);
  const [options, setOptions] = useState<ProjectSizeOptions | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [selectedSize, setSelectedSize] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    loading: boolean;
    error: string | null;
    result: Awaited<ReturnType<typeof runSizeChangeOnClient>> | null;
  }>({ loading: false, error: null, result: null });
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const previewToken = useRef(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // Reset dialog state on each open; the effect then loads fresh options.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOptionsLoading(true);
    setOptionsError(null);
    setApplyError(null);
    setProgress(null);
    previewToken.current += 1;
    fetchProjectSizeOptions(project.id)
      .then((next) => {
        if (cancelled) return;
        setOptions(next);
        setSelectedSize((current) => {
          if (
            current &&
            next.options.some((entry) => entry.sizeKey === current && entry.available)
          ) {
            return current;
          }
          return next.options.find((entry) => entry.available && !entry.current)?.sizeKey ?? null;
        });
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setOptionsError(
          cause instanceof Error ? cause.message : "Could not load the available book sizes.",
        );
      })
      .finally(() => {
        if (!cancelled) setOptionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, project.id]);

  const selectedOption = options?.options.find((entry) => entry.sizeKey === selectedSize) ?? null;
  const targetConfig: ProductConfig | null = useMemo(
    () =>
      selectedOption && project.productConfig
        ? { ...project.productConfig, size: selectedOption.sizeKey as ProductConfig["size"] }
        : null,
    [project.productConfig, selectedOption],
  );

  useEffect(() => {
    if (!open || !document || !selectedOption || !targetConfig) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPreview({ loading: false, error: null, result: null });
      return;
    }
    const token = previewToken.current + 1;
    previewToken.current = token;
    setPreview({ loading: true, error: null, result: null });
    let cancelled = false;
    (async () => {
      try {
        const context = await fetchProjectSizeChangeContext(project.id, selectedOption.sizeKey);
        if (cancelled || token !== previewToken.current) return;
        const result = await runSizeChangeOnClient({
          projectDocument: document,
          targetConfig,
          sourceVariantDocument: context.sourceVariantDocument,
          targetVariantDocument: context.targetVariantDocument,
          targetVariantFlaggedPageKeys: context.targetVariantFlaggedPageKeys,
          rules,
        });
        if (cancelled || token !== previewToken.current) return;
        setPreview({ loading: false, error: null, result });
      } catch (cause) {
        if (cancelled || token !== previewToken.current) return;
        setPreview({
          loading: false,
          error: cause instanceof Error ? cause.message : "Could not preview this size change.",
          result: null,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, document, selectedOption, targetConfig, project.id, rules]);

  const currentWrap = useMemo(
    () =>
      project.productConfig
        ? coverWrapMm(
            {
              size: project.productConfig.size,
              binding: project.productConfig.binding,
              pageCount: project.productConfig.pageCount,
            },
            rules,
          )
        : null,
    [project.productConfig, rules],
  );
  const targetWrap = useMemo(
    () =>
      targetConfig
        ? coverWrapMm(
            {
              size: targetConfig.size,
              binding: targetConfig.binding,
              pageCount: targetConfig.pageCount,
            },
            rules,
          )
        : null,
    [rules, targetConfig],
  );
  const dpiPreview = useMemo(
    () =>
      preview.result && document
        ? evaluateDpiWarnings(preview.result.document, project, rules)
        : null,
    [document, preview.result, project, rules],
  );
  const priceEstimate = useQuoteEstimate(
    selectedOption && project.productConfig
      ? {
          pageCount: project.productConfig.pageCount,
          size: selectedOption.sizeKey,
          binding: project.productConfig.binding,
          cover: project.productConfig.cover,
        }
      : null,
  );
  const priceLabel =
    priceEstimate.status === "ready"
      ? t("estimateFrom", {
          price: formatMoney(priceEstimate.quote.totalMinor, {
            currency: priceEstimate.quote.currency,
            locale: priceEstimate.quote.locale,
          }),
        })
      : priceEstimate.status === "loading"
        ? t("estimateLoading")
        : t("estimateUnavailable");

  const apply = useCallback(async () => {
    if (!selectedOption || !targetConfig || busy) return;
    setApplyError(null);
    setBusy(true);
    setProgress("Saving your latest edits…");
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error(
          "You are offline. Reconnect before changing size; your latest edits are kept on this device.",
        );
      }
      const flushed = await flushSave();
      if (!flushed) {
        throw new Error(
          "Your latest edits could not be saved before the size change. Resolve the save issue and try again.",
        );
      }
      const currentDocument = useEditorStore.getState().document;
      if (!currentDocument) throw new Error("The book is not ready yet.");
      setProgress("Preparing the target size variant…");
      const context = await fetchProjectSizeChangeContext(project.id, selectedOption.sizeKey);
      const mapped = await runSizeChangeOnClient(
        {
          projectDocument: currentDocument,
          targetConfig,
          sourceVariantDocument: context.sourceVariantDocument,
          targetVariantDocument: context.targetVariantDocument,
          targetVariantFlaggedPageKeys: context.targetVariantFlaggedPageKeys,
          rules,
        },
        {
          onProgress: (update: SizeChangeProgress) => {
            setProgress(
              update.phase === "worker"
                ? "Adapting your book in a background worker…"
                : "Adapting your book…",
            );
          },
        },
      );
      const history = useEditorStore.getState().history;
      const step = (history?.position ?? 0) + 1;
      const label = `Size changed: ${mapped.document.product.sizeLabel ?? mapped.document.product.size} → ${selectedOption.label}`;
      const candidate: PhotoBookDocument = {
        ...mapped.document,
        milestones: [
          ...mapped.document.milestones,
          {
            id: createId("milestone"),
            label: label.slice(0, 120),
            step,
            at: new Date().toISOString(),
          },
        ].slice(-100),
      };
      setProgress("Saving the resized book…");
      const result = await changeProjectSize(project.id, {
        config: targetConfig,
        document: candidate,
        baseRevision: getBaseRevision(),
      });
      const applied = replaceDocument(result.saved.document, "Change book size");
      if (!applied) {
        throw new Error("The resized book could not be applied to the editor.");
      }
      markSavedDocument(result.saved.document);
      const flaggedPages = flaggedPagesFor(
        result.saved.document,
        result.sizeChange.flaggedPageKeys,
      );
      setSizeChangeReview({
        summary: reviewSummary(result.sizeChange),
        fromSize: result.sizeChange.fromSize,
        toSize: result.sizeChange.toSize,
        fromLabel: result.sizeChange.fromLabel,
        toLabel: result.sizeChange.toLabel,
        mode: result.sizeChange.mode,
        tier: result.sizeChange.tier,
        flaggedPages,
        flaggedPageKeys: result.sizeChange.flaggedPageKeys,
      });
      onApplied(result);
      setSizeDialogOpen(false);
      onOpenChange(false);
    } catch (cause) {
      setApplyError(cause instanceof Error ? cause.message : "Could not change the book size.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }, [
    busy,
    flushSave,
    getBaseRevision,
    markSavedDocument,
    onApplied,
    onOpenChange,
    project.id,
    replaceDocument,
    rules,
    selectedOption,
    setSizeChangeReview,
    setSizeDialogOpen,
    targetConfig,
  ]);

  const noTargets = options && !options.options.some((entry) => entry.available && !entry.current);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90vh] w-[min(96vw,820px)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Change book size</DialogTitle>
          <DialogDescription>
            Keep your photos, crops and edits. Binding, cover type and page count stay the same.
            Book size can be changed while the book is a draft and unlocked.
          </DialogDescription>
        </DialogHeader>

        {optionsLoading ? (
          <p role="status" className="py-4 text-sm text-ink-600">
            Checking which sizes are available…
          </p>
        ) : null}
        {optionsError ? (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-950"
          >
            {optionsError}
          </p>
        ) : null}

        {options ? (
          <div className="space-y-4">
            <fieldset>
              <legend className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-500">
                Choose a new size
              </legend>
              {noTargets ? (
                <p className="mt-2 rounded-lg border border-line bg-surface-muted/60 p-3 text-sm text-ink-700">
                  No other sizes are available for this book with its current binding, cover and
                  page count.
                </p>
              ) : null}
              <div
                className="mt-2 grid gap-2 sm:grid-cols-2"
                role="radiogroup"
                aria-label="Book sizes"
              >
                {options.options.map((option) => {
                  const disabled = !option.available || option.current || busy;
                  const selected = selectedSize === option.sizeKey;
                  return (
                    <label
                      key={option.sizeKey}
                      htmlFor={`size-option-${option.sizeKey}`}
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm transition ${
                        selected
                          ? "border-brand-600 bg-brand-50/60 ring-1 ring-brand-600"
                          : "border-line bg-surface-raised"
                      } ${disabled ? "cursor-not-allowed opacity-70" : "hover:bg-surface-muted/50"}`}
                    >
                      <span className="sr-only">Book size </span>
                      <input
                        id={`size-option-${option.sizeKey}`}
                        type="radio"
                        name="book-size"
                        value={option.sizeKey}
                        checked={selected}
                        disabled={disabled}
                        aria-describedby={`size-${option.sizeKey}-note`}
                        onChange={() => setSelectedSize(option.sizeKey)}
                        className="mt-1 h-4 w-4 accent-brand-700"
                      />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5 font-semibold text-ink-950">
                          {option.label}
                          {option.current ? (
                            <span className="rounded-full border border-line bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold text-ink-600">
                              Current size
                            </span>
                          ) : null}
                          {option.available && !option.current ? (
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">
                              Available
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block text-xs text-ink-600">
                          {orientationLabel(option.orientation)} · {formatMm(option.trimWidthMm)} ×{" "}
                          {formatMm(option.trimHeightMm)}
                        </span>
                        <span
                          id={`size-${option.sizeKey}-note`}
                          className="mt-1 block text-[11px] text-ink-600"
                        >
                          {option.current
                            ? "This is the current size."
                            : option.available
                              ? "Offered for this template and printable with its binding."
                              : (option.reason ?? "This size is not available for this book.")}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {selectedOption && targetConfig ? (
              <section
                aria-label="Size change preview"
                className="space-y-3 rounded-xl border border-line bg-surface-muted/40 p-3.5"
              >
                <h3 className="text-sm font-semibold text-ink-950">
                  Preview · {selectedOption.label}
                </h3>
                {preview.loading ? (
                  <p role="status" className="text-xs text-ink-600">
                    Mapping pages to {selectedOption.label}…
                  </p>
                ) : null}
                {preview.error ? (
                  <p
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-950"
                  >
                    {preview.error}
                  </p>
                ) : null}
                {preview.result ? (
                  <dl className="grid gap-2 text-xs sm:grid-cols-2">
                    <div className="rounded-lg border border-line bg-surface-raised p-2">
                      <dt className="font-semibold text-ink-800">Adaptation</dt>
                      <dd className="mt-0.5 text-ink-700">
                        {preview.result.mode === "template-variant"
                          ? `Template variant · ${preview.result.tier ?? "variant"} tier`
                          : `Geometric adaptation · ${preview.result.tier ?? "fallback"} tier`}
                        {" · "}
                        {preview.result.report.quality.label} quality
                        {preview.result.flaggedPages > 0
                          ? ` · ${preview.result.flaggedPages} page${
                              preview.result.flaggedPages === 1 ? "" : "s"
                            } need review`
                          : ""}
                      </dd>
                    </div>
                    <div className="rounded-lg border border-line bg-surface-raised p-2">
                      <dt className="font-semibold text-ink-800">Price</dt>
                      <dd className="mt-0.5 text-ink-700">{priceLabel}</dd>
                    </div>
                  </dl>
                ) : null}

                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-line bg-surface-raised p-2 text-xs">
                    <h4 className="font-semibold text-ink-800">Cover wrap, spine and fit</h4>
                    {targetWrap && currentWrap ? (
                      <div className="mt-1 space-y-1 text-ink-700">
                        <p>
                          New cover wrap:{" "}
                          <span className="font-medium text-ink-950">
                            {Math.round(targetWrap.widthMm)} × {Math.round(targetWrap.heightMm)} mm
                          </span>
                        </p>
                        <p>
                          Spine width:{" "}
                          <span className="font-medium text-ink-950">
                            {targetWrap.spineMm.toFixed(1)} mm
                          </span>{" "}
                          {" · "}Turn-in {targetWrap.turnInMm} mm
                        </p>
                        <p>
                          Was {Math.round(currentWrap.widthMm)} × {Math.round(currentWrap.heightMm)}{" "}
                          mm (spine {currentWrap.spineMm.toFixed(1)} mm).
                        </p>
                        <p className="text-[11px] text-emerald-900">
                          Cover wrap recalculated for the new size and fits an available printer.
                        </p>
                      </div>
                    ) : (
                      <p className="mt-1 text-ink-600">Cover wrap will be recalculated.</p>
                    )}
                  </div>

                  <div className="rounded-lg border border-line bg-surface-raised p-2 text-xs">
                    <h4 className="font-semibold text-ink-800">Photo DPI preview</h4>
                    {dpiPreview ? (
                      <>
                        <p className="mt-1">DPI warnings for the resized frames:</p>
                        <p className="mt-1 flex flex-wrap gap-1.5">
                          <span className="rounded-full border border-red-300 bg-red-50 px-1.5 py-0.5 font-semibold text-red-950">
                            {dpiPreview.red} red zone{dpiPreview.red === 1 ? "" : "s"}
                          </span>
                          <span className="border-amber-300 bg-amber-50 text-amber-950 rounded-full border px-1.5 py-0.5 font-semibold">
                            {dpiPreview.amber} amber zone{dpiPreview.amber === 1 ? "" : "s"}
                          </span>
                        </p>
                        {dpiPreview.warnings.length > 0 ? (
                          <ul className="mt-1.5 space-y-1 text-[11px] text-ink-700">
                            {dpiPreview.warnings.slice(0, 6).map((warning) => (
                              <li key={warning.elementId} className="flex items-center gap-1.5">
                                <span
                                  aria-hidden
                                  className={`inline-block h-2 w-2 rounded-full ${
                                    warning.status === "low" ? "bg-red-600" : "bg-amber-500"
                                  }`}
                                />
                                <span>
                                  {warning.status === "low" ? "Red zone" : "Amber zone"} ·{" "}
                                  {warning.filename} · {warning.dpi} DPI
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-[11px] text-emerald-900">
                            No DPI warnings from your photo pixels at this size.
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="mt-1 text-ink-600">Checking your photos after adaptation…</p>
                    )}
                  </div>
                </div>
              </section>
            ) : null}

            {busy ? (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950"
              >
                <span
                  aria-hidden
                  className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-300 border-t-blue-800"
                />
                <span>{progress ?? "Adapting your book…"}</span>
              </div>
            ) : null}

            {applyError ? (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-950"
              >
                {applyError}
              </p>
            ) : null}
          </div>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!selectedOption || busy || preview.loading || Boolean(preview.error)}
            onClick={() => void apply()}
          >
            {busy ? "Changing size…" : "Apply size change"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditorSizeChangeNotice() {
  const review = useEditorStore((state) => state.sizeChangeReview);
  const document = useEditorStore((state) => state.document);
  const setView = useEditorStore((state) => state.setView);
  const setPageMode = useEditorStore((state) => state.setPageMode);
  const setActivePage = useEditorStore((state) => state.setActivePage);
  const setPreflightOpen = useEditorStore((state) => state.setPreflightOpen);
  const setSizeChangeReview = useEditorStore((state) => state.setSizeChangeReview);
  if (!review) return null;

  function jump(entry: SizeChangeReviewState["flaggedPages"][number]) {
    if (!document || !entry.spreadId) return;
    if (entry.spreadId === document.cover.id) {
      setView({ kind: "cover" });
      setPageMode(false);
    } else {
      const index = document.spreads.findIndex((spread) => spread.id === entry.spreadId);
      if (index >= 0) setView({ kind: "interior", index });
      if (entry.pageIndex !== undefined) {
        setPageMode(true);
        setActivePage(entry.pageIndex);
      } else {
        setPageMode(false);
      }
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-1/2 z-[160] w-[min(94vw,560px)] -translate-x-1/2 rounded-xl border border-brand-300 bg-surface-raised p-3 text-xs text-ink-900 shadow-lift"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-ink-950">
            Size changed from {review.fromLabel} to {review.toLabel}
          </p>
          <p className="mt-1 text-ink-700">{review.summary}</p>
        </div>
        <button
          type="button"
          aria-label="Dismiss size change notice"
          className="rounded px-1.5 py-0.5 text-base leading-none text-ink-500 hover:bg-surface-muted"
          onClick={() => setSizeChangeReview(null)}
        >
          ×
        </button>
      </div>
      {review.flaggedPages.length > 0 ? (
        <div className="mt-2">
          <p className="text-amber-950 font-semibold">
            Pages flagged “needs review” ({review.flaggedPages.length})
          </p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {review.flaggedPages.map((entry) => (
              <li key={`${entry.pageKey}:${entry.spreadId ?? "missing"}`}>
                <button
                  type="button"
                  className="border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100 rounded-md border px-2 py-1 text-[11px] font-medium"
                  onClick={() => jump(entry)}
                >
                  {entry.label} · needs review
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-emerald-900">No pages flagged needs review.</p>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => {
            setPreflightOpen(true);
          }}
        >
          Review changes
        </Button>
        <span className="text-[11px] text-ink-600">
          {review.mode === "template-variant" ? "Template variant" : "Geometric adaptation"}
          {review.tier ? ` · ${review.tier} tier` : ""} · Undo restores the previous size.
        </span>
      </div>
    </div>
  );
}
