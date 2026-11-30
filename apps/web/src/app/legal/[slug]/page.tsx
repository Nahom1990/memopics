import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isLegalSlug, legalNotice, legalPages, legalUpdated } from "@/lib/legal";
import { siteConfig } from "@/lib/site";

interface LegalPageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return Object.keys(legalPages).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: LegalPageProps): Promise<Metadata> {
  const { slug } = await params;

  if (!isLegalSlug(slug)) {
    return { title: "Not found" };
  }

  return {
    title: legalPages[slug].title,
    description: legalPages[slug].summary,
    robots: { index: false, follow: false },
  };
}

export default async function LegalPage({ params }: LegalPageProps) {
  const { slug } = await params;

  if (!isLegalSlug(slug)) {
    notFound();
  }

  const page = legalPages[slug];

  return (
    <div className="mx-auto max-w-3xl px-gutter py-section">
      <a
        href="/"
        className="text-sm text-ink-700 underline decoration-line underline-offset-4 hover:text-brand-700"
      >
        ← Back to {siteConfig.name}
      </a>

      <header className="mt-8 space-y-3">
        <p className="text-sm font-medium uppercase tracking-[0.22em] text-brand-700">Legal</p>
        <h1 className="font-serif text-4xl font-semibold tracking-tight text-ink-950">
          {page.title}
        </h1>
        <p className="max-w-prose text-lg text-ink-700">{page.summary}</p>
        <p className="text-ink-600 text-sm">Draft updated {legalUpdated}</p>
      </header>

      <div
        role="alert"
        className="mt-8 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
      >
        <strong className="font-semibold">DRAFT — not legal advice.</strong> {legalNotice}
      </div>

      <div className="mt-10 space-y-8">
        {page.sections.map((section) => (
          <section key={section.heading} className="space-y-2">
            <h2 className="font-serif text-2xl font-semibold text-ink-950">{section.heading}</h2>
            <p className="max-w-prose leading-relaxed text-ink-700">{section.body}</p>
          </section>
        ))}
      </div>

      <footer className="text-ink-600 mt-12 border-t border-line pt-6 text-sm">
        <p>
          Review status: <strong>{siteConfig.legalReviewStatus}</strong>. These pages are not final
          and must be reviewed before launch.
        </p>
      </footer>
    </div>
  );
}
