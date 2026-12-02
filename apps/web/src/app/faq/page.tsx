import { ChevronDownIcon } from "@photobook/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { ApiErrorState } from "@/components/api-error-state";
import { JsonLd } from "@/components/json-ld";
import { fetchContent, type FaqItem } from "@/lib/content-service";
import { siteConfig } from "@/lib/site";

export const revalidate = 600;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    title: t("faqTitle"),
    description: t("faqDescription"),
    alternates: { canonical: "/faq" },
    openGraph: {
      title: t("faqTitle"),
      description: t("faqDescription"),
      url: "/faq",
      type: "website",
    },
  };
}

export default async function FaqPage() {
  const t = await getTranslations("faq");
  let faq: FaqItem[] | null = null;

  try {
    const content = await fetchContent();
    faq = content.faq;
  } catch {
    faq = null;
  }

  if (!faq) {
    return (
      <div className="mx-auto max-w-4xl px-gutter py-16">
        <ApiErrorState compact />
      </div>
    );
  }

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };

  return (
    <>
      <JsonLd data={faqJsonLd} />
      <div className="mx-auto max-w-4xl px-gutter py-12 sm:py-16">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
          {t("eyebrow")}
        </p>
        <h1 className="mt-4 font-serif text-5xl font-semibold leading-[1.02] tracking-[-0.02em] text-ink-950 sm:text-6xl">
          {t("title")}
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-relaxed text-ink-700">{t("intro")}</p>

        <div className="mt-10 rounded-xl border border-line bg-surface-raised px-5 shadow-soft sm:px-8">
          {faq.map((item, index) => (
            <details
              key={`${item.question}-${index}`}
              className="border-b border-line last:border-b-0 [&[open]>summary>svg]:rotate-180"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-4 font-serif text-lg text-ink-950 transition-colors hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:ring-offset-surface [&::-webkit-details-marker]:hidden">
                {item.question}
                <ChevronDownIcon className="h-4 w-4 shrink-0 text-ink-500 transition-transform duration-fast" />
              </summary>
              <div className="pb-4 pt-0">
                <p className="max-w-prose text-sm leading-relaxed text-ink-700 sm:text-base">
                  {item.answer}
                </p>
              </div>
            </details>
          ))}
        </div>

        <p className="mt-8 text-sm leading-relaxed text-ink-600">{t("contact")}</p>
        <p className="mt-6 text-xs text-ink-500">
          {siteConfig.canonicalUrl.replace(/^https?:\/\//, "")}
        </p>
      </div>
    </>
  );
}
