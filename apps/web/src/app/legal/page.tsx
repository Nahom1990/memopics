import type { Metadata } from "next";

import { legalNotice, legalPages } from "@/lib/legal";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "Legal",
  description: "Draft legal pages for Luma, pending local review.",
  robots: { index: false, follow: false },
};

export default function LegalIndexPage() {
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
          Legal pages
        </h1>
        <p className="max-w-prose text-lg text-ink-700">
          These pages are drafts for local legal review. They are not final legal advice.
        </p>
      </header>
      <div
        role="alert"
        className="mt-8 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
      >
        <strong className="font-semibold">DRAFT.</strong> {legalNotice}
      </div>
      <ul className="mt-8 space-y-4">
        {Object.entries(legalPages).map(([slug, page]) => (
          <li key={slug} className="rounded-lg border border-line p-4">
            <a
              href={`/legal/${slug}`}
              className="font-serif text-xl font-semibold text-ink-950 underline decoration-line underline-offset-4 hover:text-brand-700"
            >
              {page.title}
            </a>
            <p className="mt-1 text-sm text-ink-700">{page.summary}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
