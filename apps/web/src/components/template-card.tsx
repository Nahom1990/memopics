"use client";

import { ArrowRightIcon } from "@photobook/ui";
import Link from "next/link";

import type { TemplateSummary } from "@/lib/catalog-types";
import { formatMoney } from "@/lib/price";

import { useCopy } from "./client-copy";
import { ButtonLink } from "./button-link";
import { ResponsiveImage } from "./responsive-image";

export interface TemplateCardProps {
  template: TemplateSummary;
  currency: string;
  locale: string;
  onQuickView: (template: TemplateSummary) => void;
}

export function TemplateCard({ template, currency, locale, onQuickView }: TemplateCardProps) {
  const t = useCopy("catalog");
  const price = formatMoney(template.priceFromMinor, { currency, locale });
  const tags = template.groups.slice(0, 2);

  return (
    <article className="group flex min-w-0 flex-col">
      <div className="relative overflow-hidden rounded-lg border border-line bg-surface-raised shadow-soft transition-shadow duration-300 group-hover:shadow-book">
        <button
          type="button"
          onClick={() => onQuickView(template)}
          className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
          aria-label={`${t("quickView")}: ${template.name}`}
        >
          <div className="relative aspect-[4/5] overflow-hidden bg-paper">
            <ResponsiveImage
              src={template.coverImageUrl}
              alt=""
              width={900}
              height={1125}
              sizes="(min-width: 1280px) 22vw, (min-width: 1024px) 30vw, (min-width: 640px) 44vw, 88vw"
              className="h-full w-full object-cover group-hover:scale-[1.025] motion-safe:transition-transform motion-safe:duration-500"
            />
          </div>
        </button>
        <div className="absolute left-3 top-3 flex flex-wrap gap-2">
          {template.isCustom ? (
            <span className="rounded-full bg-surface-warm/95 px-3 py-1 text-xs font-semibold text-ink-800 shadow-soft backdrop-blur">
              {t("customBadge")}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 pt-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-serif text-xl font-semibold leading-tight text-ink-950">
            <button
              type="button"
              onClick={() => onQuickView(template)}
              className="text-left underline decoration-transparent underline-offset-4 transition-colors hover:decoration-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {template.name}
            </button>
          </h3>
          <span className="shrink-0 pt-1 text-sm font-semibold text-brand-800">
            {t("fromPrice", { price })}
          </span>
        </div>

        {template.description ? (
          <p className="line-clamp-2 text-sm leading-relaxed text-ink-700">
            {template.description}
          </p>
        ) : null}

        {template.availableSizes && template.availableSizes.length > 0 ? (
          <p className="text-xs leading-relaxed text-ink-600">
            <span className="font-semibold text-ink-800">{t("sizes")}: </span>
            {template.availableSizes.map((size) => size.label).join(" · ")}
          </p>
        ) : null}

        {tags.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label={t("tags")}>
            {tags.map((tag) => (
              <li
                key={tag.key}
                className="rounded-full border border-line bg-surface-raised px-2.5 py-1 text-[0.7rem] font-medium uppercase tracking-[0.08em] text-ink-600"
              >
                {tag.name}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-2">
          <ButtonLink href={`/start?template=${encodeURIComponent(template.slug)}`} size="sm">
            {t("startDesign")}
            <ArrowRightIcon className="h-4 w-4" />
          </ButtonLink>
          <Link
            href={`/templates/${template.slug}`}
            className="inline-flex min-h-11 items-center text-sm font-medium text-ink-700 underline decoration-line underline-offset-4 transition-colors hover:text-ink-950 hover:decoration-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          >
            {t("viewDetails")}
          </Link>
        </div>
      </div>
    </article>
  );
}
