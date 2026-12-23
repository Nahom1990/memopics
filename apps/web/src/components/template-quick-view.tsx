"use client";

import {
  ArrowRightIcon,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@photobook/ui";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { browserApi } from "@/lib/api-client";
import {
  BLUR_DATA_URL,
  parseTemplatePrintDetails,
  type TemplateDetail,
  type TemplateSummary,
} from "@/lib/catalog-types";
import { formatMoney } from "@/lib/price";

import { useCopy } from "./client-copy";
import { ButtonLink } from "./button-link";

interface TemplateQuickViewProps {
  template: TemplateSummary | null;
  currency: string;
  locale: string;
  onClose: () => void;
}

export function TemplateQuickView({ template, currency, locale, onClose }: TemplateQuickViewProps) {
  const t = useCopy("catalog");

  return (
    <Dialog open={Boolean(template)} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-4xl gap-5 p-0 sm:p-0"
        closeLabel={t("closeQuickView")}
      >
        {template ? (
          <QuickViewContent
            key={template.slug}
            template={template}
            currency={currency}
            locale={locale}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function QuickViewContent({
  template,
  currency,
  locale,
}: {
  template: TemplateSummary;
  currency: string;
  locale: string;
}) {
  const t = useCopy("catalog");
  const [detail, setDetail] = useState<TemplateDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;

    browserApi
      .GET("/v1/catalog/templates/{slug}", { params: { path: { slug: template.slug } } })
      .then(({ data, response }) => {
        if (cancelled) return;
        if (!response.ok || !data) {
          throw new Error(`Template request failed (${response.status})`);
        }
        setDetail(data as TemplateDetail);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [template.slug, attempt]);

  const details = detail ? parseTemplatePrintDetails(detail.metadata) : null;
  const availableSizeLabels = (detail?.availableSizes ?? template.availableSizes ?? []).map(
    (size) => size.label,
  );
  const gallery = details?.gallery.length ? details.gallery : [template.coverImageUrl];
  const price = formatMoney(template.priceFromMinor, { currency, locale });

  function retry() {
    setError(false);
    setLoading(true);
    setAttempt((value) => value + 1);
  }

  return (
    <div className="grid md:grid-cols-[0.9fr_1.1fr]">
      <div className="relative min-h-64 overflow-hidden rounded-t-xl bg-paper md:min-h-full md:rounded-l-xl md:rounded-tr-none">
        {gallery[0] ? (
          <Image
            src={gallery[0]}
            alt=""
            fill
            sizes="(min-width: 768px) 38vw, 92vw"
            placeholder="blur"
            blurDataURL={BLUR_DATA_URL}
            className="object-cover"
            priority
          />
        ) : null}
      </div>

      <div className="max-h-[calc(100dvh-1rem)] overflow-y-auto p-5 sm:p-8 md:max-h-[min(48rem,calc(100dvh-4rem))]">
        <DialogHeader>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
            {template.series.name}
          </p>
          <DialogTitle className="text-3xl">{template.name}</DialogTitle>
          <DialogDescription className="mt-3 text-sm leading-relaxed text-ink-700">
            {template.description ?? template.name}
          </DialogDescription>
        </DialogHeader>

        <p className="mt-5 font-serif text-2xl font-semibold text-brand-800">
          {t("fromPrice", { price })}
        </p>

        <div aria-live="polite" className="mt-5">
          {loading ? (
            <p className="text-sm text-ink-500">{t("loading")}</p>
          ) : error ? (
            <div className="rounded-lg border border-line bg-surface-muted p-4" role="alert">
              <p className="text-sm font-medium text-ink-900">{t("errorTitle")}</p>
              <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={retry}>
                {t("retry")}
              </Button>
            </div>
          ) : details ? (
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              {availableSizeLabels.length > 0 || details.sizes.length > 0 ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
                    {t("sizes")}
                  </dt>
                  <dd className="mt-1 leading-relaxed text-ink-800">
                    {(availableSizeLabels.length > 0 ? availableSizeLabels : details.sizes).join(
                      " · ",
                    )}
                  </dd>
                </div>
              ) : null}
              {details.bindings.length > 0 ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
                    {t("bindings")}
                  </dt>
                  <dd className="mt-1 leading-relaxed text-ink-800">
                    {details.bindings.join(" · ")}
                  </dd>
                </div>
              ) : null}
              {details.pages ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
                    {t("pages")}
                  </dt>
                  <dd className="mt-1 text-ink-800">{details.pages}</dd>
                </div>
              ) : null}
              {details.paper ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
                    {t("paper")}
                  </dt>
                  <dd className="mt-1 text-ink-800">{details.paper}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </div>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <ButtonLink href={`/start?template=${encodeURIComponent(template.slug)}`}>
            {t("startDesign")}
            <ArrowRightIcon className="h-4 w-4" />
          </ButtonLink>
          <Link
            href={`/templates/${template.slug}`}
            className="inline-flex min-h-11 items-center text-sm font-medium text-ink-700 underline decoration-line underline-offset-4 hover:text-ink-950 hover:decoration-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          >
            {t("viewDetails")}
          </Link>
        </div>

        {details?.gallery[1] ? (
          <div className="mt-6 hidden grid-cols-2 gap-2 sm:grid">
            {details.gallery.slice(1, 3).map((image) => (
              <div
                key={image}
                className="relative aspect-[4/5] overflow-hidden rounded-md bg-paper"
              >
                <Image
                  src={image}
                  alt=""
                  fill
                  sizes="20vw"
                  placeholder="blur"
                  blurDataURL={BLUR_DATA_URL}
                  className="object-cover"
                />
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
