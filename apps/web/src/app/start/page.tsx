import { ArrowRightIcon } from "@photobook/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { ButtonLink } from "@/components/button-link";
import { fetchTemplate } from "@/lib/catalog-service";
import { getSiteSettings } from "@/lib/site-settings";

export const metadata: Metadata = {
  title: "Start designing",
  robots: { index: false, follow: false },
};

interface StartPageProps {
  searchParams: Promise<{ template?: string }>;
}

export default async function StartPage({ searchParams }: StartPageProps) {
  const [{ template: templateSlug }, t, settings] = await Promise.all([
    searchParams,
    getTranslations("start"),
    getSiteSettings(),
  ]);

  const template = templateSlug ? await fetchTemplate(templateSlug).catch(() => null) : null;

  return (
    <div className="mx-auto max-w-4xl px-gutter py-16 sm:py-24">
      <div className="relative overflow-hidden rounded-2xl border border-line bg-surface-raised px-6 py-12 shadow-book sm:px-12 sm:py-16">
        <div
          className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-brand-100/70 blur-2xl"
          aria-hidden="true"
        />
        <div className="relative max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
            {t("eyebrow")}
          </p>
          <h1 className="mt-4 font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl">
            {t("title")}
          </h1>
          <p className="mt-5 text-base leading-relaxed text-ink-700">{t("body")}</p>
          {template ? (
            <p className="mt-6 rounded-lg border border-line bg-surface-muted px-4 py-3 text-sm text-ink-800">
              {t("selected", { template: template.name })}
            </p>
          ) : null}
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <ButtonLink href="/#templates" size="lg" variant="secondary">
              {t("back")}
            </ButtonLink>
            <ButtonLink href="/" size="lg">
              {t("home")}
              <ArrowRightIcon className="h-4 w-4" />
            </ButtonLink>
          </div>
          <p className="mt-8 text-xs leading-relaxed text-ink-500">
            {settings.brand.name} · {settings.brand.primarySlogan}
          </p>
        </div>
      </div>
    </div>
  );
}
