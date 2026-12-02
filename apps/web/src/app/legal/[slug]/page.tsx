import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { isLegalSlug, legalNotice, legalPages, legalUpdated } from "@/lib/legal";
import { getSiteSettings } from "@/lib/site-settings";

interface LegalPageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return Object.keys(legalPages).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: LegalPageProps): Promise<Metadata> {
  const { slug } = await params;

  if (!isLegalSlug(slug)) {
    return { title: "Not found", robots: { index: false, follow: false } };
  }

  return {
    title: legalPages[slug].title,
    description: legalPages[slug].summary,
    alternates: { canonical: `/legal/${slug}` },
    robots: { index: false, follow: false },
  };
}

export default async function LegalPage({ params }: LegalPageProps) {
  const [{ slug }, t, settings] = await Promise.all([
    params,
    getTranslations("legal"),
    getSiteSettings(),
  ]);

  if (!isLegalSlug(slug)) {
    notFound();
  }

  const page = legalPages[slug];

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
          {page.title}
        </h1>
        <p className="max-w-prose text-lg text-ink-700">{page.summary}</p>
        <p className="text-sm text-ink-600">{t("updated", { date: legalUpdated })}</p>
      </header>

      <div
        role="alert"
        className="mt-8 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-ink-900"
      >
        <strong className="font-semibold">{t("draftTitle")}</strong> {t("draftBody")} {legalNotice}
      </div>

      <div className="mt-10 space-y-8">
        {page.sections.map((section) => (
          <section key={section.heading} className="space-y-2">
            <h2 className="font-serif text-2xl font-semibold text-ink-950">{section.heading}</h2>
            <p className="max-w-prose leading-relaxed text-ink-700">{section.body}</p>
          </section>
        ))}
      </div>

      <footer className="mt-12 border-t border-line pt-6 text-sm text-ink-600">
        <p>{t("reviewNote")}</p>
      </footer>
    </div>
  );
}
