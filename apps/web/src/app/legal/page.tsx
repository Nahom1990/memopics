import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { legalNotice, legalPages } from "@/lib/legal";
import { getSiteSettings } from "@/lib/site-settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal");
  return {
    title: t("indexTitle"),
    description: t("indexIntro"),
    robots: { index: false, follow: false },
  };
}

export default async function LegalIndexPage() {
  const [t, settings] = await Promise.all([getTranslations("legal"), getSiteSettings()]);

  return (
    <div className="mx-auto max-w-3xl px-gutter py-12 sm:py-16">
      <Link
        href="/"
        className="inline-flex min-h-11 items-center text-sm text-ink-700 underline decoration-line underline-offset-4 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
      >
        ← {t("back", { brand: settings.brand.name })}
      </Link>
      <header className="mt-8 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
          {t("eyebrow")}
        </p>
        <h1 className="font-serif text-4xl font-semibold tracking-tight text-ink-950 sm:text-5xl">
          {t("indexTitle")}
        </h1>
        <p className="max-w-prose text-lg text-ink-700">{t("indexIntro")}</p>
      </header>
      <div
        role="alert"
        className="mt-8 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-ink-900"
      >
        <strong className="font-semibold">{t("draftTitle")}</strong> {legalNotice}
      </div>
      <ul className="mt-8 space-y-4">
        {Object.entries(legalPages).map(([slug, page]) => (
          <li key={slug} className="rounded-lg border border-line bg-surface-raised p-4">
            <Link
              href={`/legal/${slug}`}
              className="font-serif text-xl font-semibold text-ink-950 underline decoration-line underline-offset-4 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {page.title}
            </Link>
            <p className="mt-1 text-sm text-ink-700">{page.summary}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
