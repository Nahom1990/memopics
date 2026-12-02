import { ArrowRightIcon } from "@photobook/ui";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { ApiErrorState } from "@/components/api-error-state";
import { ButtonLink } from "@/components/button-link";
import { JsonLd } from "@/components/json-ld";
import { CatalogRequestError, fetchAllTemplateSlugs, fetchTemplate } from "@/lib/catalog-service";
import { BLUR_DATA_URL, parseTemplatePrintDetails, type TemplateDetail } from "@/lib/catalog-types";
import { formatMoney } from "@/lib/price";
import { getSiteSettings } from "@/lib/site-settings";
import { siteConfig } from "@/lib/site";

export const revalidate = 300;

interface TemplatePageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  const templates = await fetchAllTemplateSlugs();
  return templates.map(({ slug }) => ({ slug }));
}

async function loadTemplate(slug: string): Promise<TemplateDetail | null> {
  try {
    return await fetchTemplate(slug);
  } catch (error) {
    if (error instanceof CatalogRequestError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export async function generateMetadata({ params }: TemplatePageProps): Promise<Metadata> {
  const [{ slug }, t, settings] = await Promise.all([
    params,
    getTranslations("meta"),
    getSiteSettings(),
  ]);
  const template = await loadTemplate(slug).catch(() => null);

  if (!template) {
    return {
      title: t("notFoundTitle"),
      robots: { index: false, follow: false },
    };
  }

  const description =
    template.description ??
    `${template.name} from the ${template.series.name} series by ${settings.brand.name}.`;

  return {
    title: template.name,
    description,
    alternates: { canonical: `/templates/${template.slug}` },
    openGraph: {
      type: "website",
      title: template.name,
      description,
      url: `/templates/${template.slug}`,
      siteName: settings.brand.name,
    },
    twitter: {
      card: "summary_large_image",
      title: template.name,
      description,
    },
  };
}

export default async function TemplatePage({ params }: TemplatePageProps) {
  const [{ slug }, settings, t, catalog] = await Promise.all([
    params,
    getSiteSettings(),
    getTranslations("detail"),
    getTranslations("catalog"),
  ]);

  let template: TemplateDetail | null;
  try {
    template = await loadTemplate(slug);
  } catch {
    return (
      <div className="mx-auto max-w-4xl px-gutter py-16">
        <ApiErrorState compact />
      </div>
    );
  }

  if (!template) notFound();

  const details = parseTemplatePrintDetails(template.metadata);
  const gallery = details.gallery.length > 0 ? details.gallery : [template.coverImageUrl];
  const price = formatMoney(template.priceFromMinor, {
    currency: settings.currency.code,
    locale: settings.currency.locale,
  });

  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: template.name,
    description: template.description ?? undefined,
    image: gallery.map((image) => `${siteConfig.canonicalUrl}${image}`),
    brand: { "@type": "Brand", name: settings.brand.name },
    category: template.series.name,
    offers: {
      "@type": "Offer",
      priceCurrency: template.currency,
      price: (template.priceFromMinor / 100).toFixed(2),
      availability: "https://schema.org/InStock",
      url: `${siteConfig.canonicalUrl}/templates/${template.slug}`,
    },
  };

  return (
    <>
      <JsonLd data={product} />
      <div className="mx-auto max-w-7xl px-gutter py-10 sm:py-14">
        <Link
          href="/#templates"
          className="inline-flex min-h-11 items-center text-sm font-medium text-ink-600 underline decoration-line underline-offset-4 hover:text-ink-950 hover:decoration-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          ← {t("back")}
        </Link>

        <div className="mt-6 grid gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
          <section aria-label={t("galleryLabel")} className="space-y-3">
            <div className="relative aspect-[4/5] overflow-hidden rounded-xl border border-line bg-paper shadow-soft">
              <Image
                src={gallery[0] ?? template.coverImageUrl}
                alt={`${template.name} cover preview`}
                fill
                priority
                fetchPriority="high"
                sizes="(min-width: 1024px) 52vw, 92vw"
                placeholder="blur"
                blurDataURL={BLUR_DATA_URL}
                className="object-cover"
              />
            </div>
            {gallery.length > 1 ? (
              <div className="grid grid-cols-2 gap-3">
                {gallery.slice(1, 3).map((image) => (
                  <div
                    key={image}
                    className="relative aspect-[4/5] overflow-hidden rounded-lg border border-line bg-paper"
                  >
                    <Image
                      src={image}
                      alt=""
                      fill
                      sizes="(min-width: 1024px) 25vw, 44vw"
                      placeholder="blur"
                      blurDataURL={BLUR_DATA_URL}
                      className="object-cover"
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <section className="lg:pt-6">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">
              {template.series.name}
            </p>
            <h1 className="mt-3 font-serif text-4xl font-semibold leading-[1.02] tracking-[-0.02em] text-ink-950 sm:text-5xl lg:text-6xl">
              {template.name}
            </h1>
            {template.description ? (
              <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-700 sm:text-lg">
                {template.description}
              </p>
            ) : null}

            <p className="mt-7 font-serif text-3xl font-semibold text-brand-800">
              {catalog("fromPrice", { price })}
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <ButtonLink href={`/start?template=${encodeURIComponent(template.slug)}`} size="lg">
                {t("start")}
                <ArrowRightIcon className="h-4 w-4" />
              </ButtonLink>
              <ButtonLink href="/#templates" size="lg" variant="secondary">
                {t("collection")}
              </ButtonLink>
            </div>

            {template.groups.length > 0 ? (
              <ul className="mt-6 flex flex-wrap gap-2" aria-label={catalog("tags")}>
                {template.groups.map((group) => (
                  <li
                    key={group.key}
                    className="rounded-full border border-line bg-surface-raised px-3 py-1 text-xs font-medium uppercase tracking-[0.08em] text-ink-600"
                  >
                    {group.name}
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="mt-10 border-t border-line pt-8">
              <h2 className="font-serif text-2xl font-semibold text-ink-950">{t("details")}</h2>
              <dl className="mt-5 grid gap-5 text-sm sm:grid-cols-2">
                {details.sizes.length > 0 ? (
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
                      {catalog("sizes")}
                    </dt>
                    <dd className="mt-1 leading-relaxed text-ink-800">
                      {details.sizes.join(" · ")}
                    </dd>
                  </div>
                ) : null}
                {details.bindings.length > 0 ? (
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
                      {catalog("bindings")}
                    </dt>
                    <dd className="mt-1 leading-relaxed text-ink-800">
                      {details.bindings.join(" · ")}
                    </dd>
                  </div>
                ) : null}
                {details.pages ? (
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
                      {catalog("pages")}
                    </dt>
                    <dd className="mt-1 text-ink-800">{details.pages}</dd>
                  </div>
                ) : null}
                {details.paper ? (
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
                      {catalog("paper")}
                    </dt>
                    <dd className="mt-1 text-ink-800">{details.paper}</dd>
                  </div>
                ) : null}
              </dl>
              <p className="mt-6 text-xs leading-relaxed text-ink-500">{catalog("priceNote")}</p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
