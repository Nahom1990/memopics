"use client";

import { formatMoney } from "@photobook/pricing";
import { Button, cn } from "@photobook/ui";
import {
  coverWrapMm,
  getBinding,
  getSize,
  validateProductConfig,
  type BindingKey,
  type CoverKey,
  type ProductConfig,
  type ProductRules,
  type SizeKey,
  type SizeOrientation,
} from "@photobook/projects";
import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState } from "react";

import { createProject } from "@/lib/project-client";

import { useCopy } from "../client-copy";

interface ConfiguratorTemplate {
  slug: string;
  name: string;
  description: string | null;
  coverImageUrl: string;
}

export function ProjectConfigurator({
  template,
  rules,
  initialConfig,
  availability,
  allowedSizes,
}: {
  template: ConfiguratorTemplate & { priceFromMinor: number; currency: string };
  rules: ProductRules;
  initialConfig: ProductConfig;
  availability: Record<string, boolean>;
  allowedSizes?: string[] | undefined;
}) {
  const t = useCopy("start");
  const router = useRouter();
  const [config, setConfig] = useState<ProductConfig>(initialConfig);
  const [orientationFilter, setOrientationFilter] = useState<"all" | SizeOrientation>("all");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKey = useRef<string>(crypto.randomUUID());
  const bindingId = useId();

  const isAvailable = (sizeKey: string, bindingKey: BindingKey, coverKey: CoverKey) =>
    (!allowedSizes || allowedSizes.includes(sizeKey)) &&
    (availability[`${sizeKey}|${bindingKey}|${coverKey}`] ?? false);
  const baseIssues = useMemo(() => validateProductConfig(config, rules), [config, rules]);
  const selectedAvailable = isAvailable(config.size, config.binding, config.cover);
  const issues = useMemo(
    () =>
      selectedAvailable
        ? baseIssues
        : [
            ...baseIssues,
            {
              field: "availability" as const,
              code: "not_available",
              message:
                "This size isn't available with the selected binding and cover yet. Choose another option.",
            },
          ],
    [baseIssues, selectedAvailable],
  );
  const binding = getBinding(config.binding, rules);
  const selectedSize = getSize(config.size, rules);
  const cover = rules.covers.find((entry) => entry.key === config.cover);
  const wrap = coverWrapMm(config, rules);
  const visibleSizes = rules.sizes
    .filter(
      (size) =>
        (!allowedSizes || allowedSizes.includes(size.key)) &&
        (orientationFilter === "all" || size.orientation === orientationFilter),
    )
    .sort((left, right) => left.sortOrder - right.sortOrder);
  const maxWidth = Math.max(...rules.sizes.map((size) => size.trimWidthMm), 1);
  const maxHeight = Math.max(...rules.sizes.map((size) => size.trimHeightMm), 1);
  const recommendedLongEdge = (widthMm: number, heightMm: number) =>
    Math.ceil((Math.max(widthMm, heightMm) / 25.4) * rules.dpi.good);

  function chooseBinding(nextBinding: BindingKey) {
    const next = getBinding(nextBinding, rules);
    const currentCoverAllowed = rules.covers.some(
      (entry) => entry.key === config.cover && entry.allowedBindings.includes(nextBinding),
    );
    const coverKey = currentCoverAllowed
      ? config.cover
      : (rules.covers.find((entry) => entry.allowedBindings.includes(nextBinding))?.key ??
        config.cover);
    const availableSizes = rules.sizes
      .filter(
        (size) =>
          size.allowedBindings.includes(nextBinding) &&
          isAvailable(size.key, nextBinding, coverKey),
      )
      .sort((left, right) => left.sortOrder - right.sortOrder);
    const size =
      availableSizes.find((entry) => entry.key === config.size)?.key ??
      availableSizes[0]?.key ??
      config.size;
    setConfig({
      ...config,
      binding: nextBinding,
      size,
      cover: coverKey,
      pageCount: Math.max(next.minPages, Math.min(config.pageCount, next.maxPages)),
    });
  }

  function chooseSize(size: SizeKey) {
    if (!isAvailable(size, config.binding, config.cover)) return;
    setConfig({ ...config, size });
  }

  function chooseCover(coverKey: CoverKey) {
    const nextCover = rules.covers.find((entry) => entry.key === coverKey);
    if (!nextCover?.allowedBindings.includes(config.binding)) return;
    const size = isAvailable(config.size, config.binding, coverKey)
      ? config.size
      : (rules.sizes.find(
          (entry) =>
            entry.allowedBindings.includes(config.binding) &&
            isAvailable(entry.key, config.binding, coverKey),
        )?.key ?? config.size);
    setConfig({ ...config, cover: coverKey, size });
  }

  function setPages(next: number) {
    const clamped = Math.max(binding.minPages, Math.min(binding.maxPages, next));
    setConfig({ ...config, pageCount: clamped });
  }

  async function submit() {
    if (issues.length > 0 || pending) return;
    setPending(true);
    setError(null);
    try {
      const project = await createProject({
        templateSlug: template.slug,
        title: template.name,
        config,
        idempotencyKey: idempotencyKey.current,
      });
      router.push(`/projects/${project.id}/upload`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("createError"));
      setPending(false);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <div className="space-y-8">
        <section
          aria-labelledby="size-heading"
          className="rounded-xl border border-line bg-surface-raised p-5 shadow-soft sm:p-7"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
                {t("sizeEyebrow")}
              </p>
              <h2 id="size-heading" className="mt-1 font-serif text-2xl font-semibold text-ink-950">
                {t("sizeTitle")}
              </h2>
            </div>
            <p className="text-sm text-ink-600">{selectedSize.displayName}</p>
          </div>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-ink-700">{t("sizeBody")}</p>
          <div
            role="group"
            aria-label="Filter sizes by orientation"
            className="mt-4 flex flex-wrap gap-2"
          >
            {(["all", "square", "portrait", "landscape"] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                aria-pressed={orientationFilter === filter}
                onClick={() => setOrientationFilter(filter)}
                className={cn(
                  "min-h-10 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600",
                  orientationFilter === filter
                    ? "border-brand-600 bg-brand-700 text-white"
                    : "border-line bg-surface-warm text-ink-700 hover:border-brand-300",
                )}
              >
                {t(`orientation_${filter}`)}
              </button>
            ))}
          </div>
          <div
            role="radiogroup"
            aria-labelledby="size-heading"
            className="mt-5 grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-3"
          >
            {visibleSizes.map((size) => {
              const available =
                size.allowedBindings.includes(config.binding) &&
                isAvailable(size.key, config.binding, config.cover);
              const active = config.size === size.key;
              const previewScale = 72;
              const boxW = Math.max(8, (size.trimWidthMm / maxWidth) * previewScale);
              const boxH = Math.max(8, (size.trimHeightMm / maxHeight) * previewScale);
              const price = formatMoney(Math.round(template.priceFromMinor * size.priceFactor), {
                currency: template.currency,
                locale: "en-ET",
              });
              return (
                <label
                  key={size.key}
                  className={cn(
                    "relative flex min-w-0 cursor-pointer flex-col rounded-lg border p-4 transition-colors focus-within:ring-2 focus-within:ring-brand-600",
                    active
                      ? "border-brand-500 bg-brand-50/70 ring-1 ring-brand-500"
                      : "border-line bg-surface-warm hover:border-brand-300",
                    !available && "cursor-not-allowed opacity-60 hover:border-line",
                  )}
                >
                  <input
                    className="sr-only"
                    type="radio"
                    name="size"
                    value={size.key}
                    checked={active}
                    onChange={() => chooseSize(size.key)}
                    disabled={!available}
                  />
                  <span className="flex h-24 items-center justify-center rounded-md bg-paper">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "rounded-[2px] border shadow-sm",
                        active ? "border-brand-600 bg-brand-200" : "border-ink-400 bg-white",
                      )}
                      style={{ width: `${boxW}px`, height: `${boxH}px` }}
                    />
                  </span>
                  <span className="mt-3 font-serif text-lg font-semibold leading-tight text-ink-950">
                    {size.displayName}
                  </span>
                  <span className="text-xs font-medium text-brand-800">{size.marketingLabel}</span>
                  <span className="mt-2 text-xs leading-relaxed text-ink-600">
                    {size.trimWidthMm} × {size.trimHeightMm} mm · {t("bleed", { mm: size.bleedMm })}
                  </span>
                  <span className="mt-1 text-xs leading-relaxed text-ink-600">
                    {t("recommendedResolution", {
                      px: recommendedLongEdge(size.trimWidthMm, size.trimHeightMm),
                    })}
                  </span>
                  <span className="mt-2 text-sm font-semibold text-ink-900">
                    {t("fromPrice", { price })}
                  </span>
                  {!available ? (
                    <span className="mt-2 text-xs font-medium text-clay">
                      {t("sizeUnavailable")}
                    </span>
                  ) : null}
                </label>
              );
            })}
          </div>
          {visibleSizes.length === 0 ? (
            <p className="mt-4 text-sm text-ink-600">{t("noFilterSizes")}</p>
          ) : null}
        </section>

        <section
          aria-labelledby="binding-heading"
          className="rounded-xl border border-line bg-surface-raised p-5 shadow-soft sm:p-7"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
            {t("bindingEyebrow")}
          </p>
          <h2 id="binding-heading" className="mt-1 font-serif text-2xl font-semibold text-ink-950">
            {t("bindingTitle")}
          </h2>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-ink-700">
            {t("bindingBody")}
          </p>
          <div className="mt-5 space-y-3" id={bindingId}>
            {rules.bindings.map((entry) => {
              const active = config.binding === entry.key;
              return (
                <label
                  key={entry.key}
                  htmlFor={`binding-${entry.key}`}
                  className={cn(
                    "flex cursor-pointer gap-3 rounded-lg border p-4 transition-colors",
                    active
                      ? "border-brand-500 bg-brand-50/70 ring-1 ring-brand-500"
                      : "border-line bg-surface-warm hover:border-brand-300",
                  )}
                >
                  <input
                    id={`binding-${entry.key}`}
                    aria-label={entry.label}
                    className="mt-1 h-4 w-4 accent-brand-600"
                    type="radio"
                    name="binding"
                    value={entry.key}
                    checked={active}
                    onChange={() => chooseBinding(entry.key)}
                  />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-serif text-lg font-semibold text-ink-950">
                        {entry.label}
                      </span>
                      <span className="text-xs font-medium text-ink-600">
                        {t("pageRange", { min: entry.minPages, max: entry.maxPages })}
                      </span>
                    </span>
                    <span className="mt-1 block text-sm leading-relaxed text-ink-700">
                      {entry.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </section>

        <section
          aria-labelledby="cover-heading"
          className="rounded-xl border border-line bg-surface-raised p-5 shadow-soft sm:p-7"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
            {t("coverEyebrow")}
          </p>
          <h2 id="cover-heading" className="mt-1 font-serif text-2xl font-semibold text-ink-950">
            {t("coverTitle")}
          </h2>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-ink-700">{t("coverBody")}</p>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            {rules.covers.map((entry) => {
              const available = entry.allowedBindings.includes(config.binding);
              const active = config.cover === entry.key;
              return (
                <label
                  key={entry.key}
                  htmlFor={`cover-${entry.key}`}
                  className={cn(
                    "flex min-h-28 cursor-pointer flex-col justify-between rounded-lg border p-4 transition-colors",
                    active
                      ? "border-brand-500 bg-brand-50/70 ring-1 ring-brand-500"
                      : "border-line bg-surface-warm hover:border-brand-300",
                    !available && "cursor-not-allowed opacity-55 hover:border-line",
                  )}
                >
                  <input
                    id={`cover-${entry.key}`}
                    className="sr-only"
                    type="radio"
                    name="cover"
                    value={entry.key}
                    checked={active}
                    onChange={() => chooseCover(entry.key)}
                    disabled={!available}
                  />
                  <span className="font-serif text-base font-semibold text-ink-950">
                    {entry.label}
                  </span>
                  {!available ? (
                    <span className="mt-2 text-xs font-medium text-clay">
                      {t("unavailableWith", { binding: binding.label })}
                    </span>
                  ) : (
                    <span className="mt-2 text-xs text-ink-600">{t("coverOption")}</span>
                  )}
                </label>
              );
            })}
          </div>
        </section>

        <section
          aria-labelledby="pages-heading"
          className="rounded-xl border border-line bg-surface-raised p-5 shadow-soft sm:p-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
                {t("pagesEyebrow")}
              </p>
              <h2
                id="pages-heading"
                className="mt-1 font-serif text-2xl font-semibold text-ink-950"
              >
                {t("pagesTitle")}
              </h2>
              <p className="mt-2 max-w-prose text-sm leading-relaxed text-ink-700">
                {t("pagesBody", { min: binding.minPages, max: binding.maxPages })}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label={t("decreasePages")}
                onClick={() => setPages(config.pageCount - binding.pageStep)}
                disabled={config.pageCount <= binding.minPages}
              >
                −
              </Button>
              <label className="min-w-20 text-center">
                <span className="sr-only">{t("pageCountLabel")}</span>
                <input
                  className="w-20 rounded-md border border-line bg-surface-raised px-2 py-2 text-center font-serif text-lg font-semibold text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                  type="number"
                  inputMode="numeric"
                  min={binding.minPages}
                  max={binding.maxPages}
                  step={binding.pageStep}
                  value={config.pageCount}
                  onChange={(event) => setPages(Number(event.target.value) || binding.minPages)}
                />
              </label>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label={t("increasePages")}
                onClick={() => setPages(config.pageCount + binding.pageStep)}
                disabled={config.pageCount >= binding.maxPages}
              >
                +
              </Button>
            </div>
          </div>
        </section>

        {issues.length > 0 ? (
          <div role="alert" className="rounded-xl border border-clay/40 bg-clay/10 px-5 py-4">
            <p className="font-semibold text-ink-900">{t("issuesTitle")}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-ink-900">
              {issues.map((issue) => (
                <li key={`${issue.field}-${issue.code}`}>{issue.message}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <aside className="lg:sticky lg:top-28">
        <div className="overflow-hidden rounded-xl border border-line bg-surface-raised shadow-book">
          <div className="relative aspect-[4/3] overflow-hidden bg-paper">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={template.coverImageUrl}
              alt=""
              className="h-full w-full object-cover"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-ink-950/45 via-transparent to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/80">
                {t("selectedTemplate")}
              </p>
              <p className="mt-1 font-serif text-2xl font-semibold text-white">{template.name}</p>
            </div>
          </div>
          <div className="space-y-4 p-5">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-ink-600">{t("summarySize")}</dt>
                <dd className="text-right font-medium text-ink-900">{selectedSize.label}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-600">{t("summaryBinding")}</dt>
                <dd className="text-right font-medium text-ink-900">{binding.label}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-600">{t("summaryCover")}</dt>
                <dd className="text-right font-medium text-ink-900">
                  {cover?.label ?? config.cover}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-600">{t("summaryPages")}</dt>
                <dd className="text-right font-medium text-ink-900">{config.pageCount}</dd>
              </div>
            </dl>
            <div className="rounded-lg bg-surface-muted px-3 py-3 text-xs leading-relaxed text-ink-700">
              <p>
                {t("coverWrap", {
                  width: Math.round(wrap.widthMm),
                  height: Math.round(wrap.heightMm),
                })}
              </p>
            </div>
            {error ? (
              <p role="alert" className="text-sm leading-relaxed text-clay">
                {error}
              </p>
            ) : null}
            <Button
              type="button"
              size="lg"
              className="w-full"
              onClick={submit}
              disabled={pending || issues.length > 0}
            >
              {pending ? t("creating") : t("continue")}
            </Button>
            <p className="text-center text-xs leading-relaxed text-ink-500">{t("saveNote")}</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
