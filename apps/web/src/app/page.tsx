import { ArrowRightIcon } from "@photobook/ui";
import { getTranslations } from "next-intl/server";

import { ApiErrorState } from "@/components/api-error-state";
import { ButtonLink } from "@/components/button-link";
import { ResponsiveImage } from "@/components/responsive-image";
import { JsonLd } from "@/components/json-ld";
import { TemplateBrowser } from "@/components/template-browser";
import { fetchCatalogGroups, fetchTemplateShelf } from "@/lib/catalog-service";
import type { CatalogGroup } from "@/lib/catalog";
import { getSiteSettings } from "@/lib/site-settings";
import { siteConfig } from "@/lib/site";

export const revalidate = 300;

interface HomePageProps {
  searchParams: Promise<{ group?: string; sub?: string }>;
}

const steps = [
  { title: "step1Title", body: "step1Body" },
  { title: "step2Title", body: "step2Body" },
  { title: "step3Title", body: "step3Body" },
  { title: "step4Title", body: "step4Body" },
] as const;

const highlights = [
  { title: "highlight1Title", body: "highlight1Body" },
  { title: "highlight2Title", body: "highlight2Body" },
  { title: "highlight3Title", body: "highlight3Body" },
] as const;

function validSelection(groups: CatalogGroup[], groupSlug?: string, subSlug?: string) {
  const group = groups.find((item) => item.slug === groupSlug) ?? null;
  const sub = subSlug && group?.children.some((item) => item.slug === subSlug) ? subSlug : null;
  return { groupSlug: group?.slug ?? null, subSlug: sub };
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const [home, settings, params] = await Promise.all([
    getTranslations("home"),
    getSiteSettings(),
    searchParams,
  ]);

  let groups: CatalogGroup[] = [];
  let shelf: Awaited<ReturnType<typeof fetchTemplateShelf>> | null = null;
  let catalogError = false;

  try {
    const groupResult = await fetchCatalogGroups();
    groups = groupResult.items;
    const selectedQuery = validSelection(groups, params.group, params.sub);
    shelf = await fetchTemplateShelf(selectedQuery.subSlug ?? selectedQuery.groupSlug ?? undefined);
  } catch {
    catalogError = true;
  }

  const selected = validSelection(groups, params.group, params.sub);

  const itemList = shelf
    ? {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: `${settings.brand.name} — photo book templates`,
        numberOfItems: shelf.items.length,
        itemListElement: shelf.items.map((template, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: `${siteConfig.canonicalUrl}/templates/${template.slug}`,
          name: template.name,
        })),
      }
    : null;

  return (
    <>
      {itemList ? <JsonLd data={itemList} /> : null}

      <section className="relative overflow-hidden border-b border-line bg-gradient-to-br from-brand-50 via-surface-warm to-sage/50">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-gutter py-14 md:grid-cols-[1.05fr_0.95fr] md:py-20 lg:gap-20 lg:py-24">
          <div className="relative z-10 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-700">
              {settings.brand.secondarySlogan}
            </p>
            <h1 className="mt-5 font-serif text-5xl font-semibold leading-[0.98] tracking-[-0.03em] text-ink-950 sm:text-6xl lg:text-7xl">
              {settings.brand.primarySlogan}
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-ink-700 sm:text-lg">
              {home("heroBody")}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <ButtonLink href="/start" size="lg">
                {home("heroPrimary")}
                <ArrowRightIcon className="h-4 w-4" />
              </ButtonLink>
              <ButtonLink href="#templates" size="lg" variant="secondary">
                {home("heroSecondary")}
              </ButtonLink>
            </div>
            <p className="mt-7 text-xs font-medium uppercase tracking-[0.12em] text-ink-500">
              {home("heroNote")}
            </p>
          </div>

          <div className="relative mx-auto w-full max-w-lg md:max-w-none">
            <div
              className="absolute -left-5 top-10 h-32 w-32 rounded-full border border-brand-200/80 bg-brand-100/30 blur-sm"
              aria-hidden="true"
            />
            <div
              className="absolute -right-4 bottom-12 h-40 w-40 rounded-full bg-sage/80 blur-2xl"
              aria-hidden="true"
            />
            <div className="relative rotate-[1.5deg] overflow-hidden rounded-2xl border border-white/70 bg-surface-raised p-2 shadow-book motion-safe:transition-transform motion-safe:duration-700 motion-safe:hover:rotate-0">
              <ResponsiveImage
                src="/art/hero-book.webp"
                alt="An open photo book with abstract warm photographs"
                width={900}
                height={1100}
                priority
                sizes="(min-width: 1024px) 42vw, (min-width: 768px) 46vw, 92vw"
                className="h-auto w-full rounded-xl"
              />
            </div>
            <div className="absolute -bottom-5 left-5 rounded-full border border-line bg-surface-raised px-4 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-ink-700 shadow-soft sm:left-10">
              {home("eyebrow")}
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="how-title" className="mx-auto max-w-7xl px-gutter py-16 sm:py-20">
        <div className="grid gap-6 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
              {home("howEyebrow")}
            </p>
            <h2
              id="how-title"
              className="mt-3 max-w-md font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl"
            >
              {home("howTitle")}
            </h2>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-ink-700 sm:text-base">
              {home("howIntro")}
            </p>
          </div>
          <ol className="grid gap-x-8 gap-y-8 sm:grid-cols-2">
            {steps.map((step, index) => (
              <li key={step.title} className="border-t border-line pt-5">
                <span className="font-serif text-2xl text-brand-600">0{index + 1}</span>
                <h3 className="mt-2 font-serif text-xl font-semibold text-ink-950">
                  {home(step.title)}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-700">{home(step.body)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section
        aria-labelledby="templates-title"
        className="border-t border-line bg-surface-raised/45"
      >
        <div className="mx-auto max-w-7xl px-gutter py-16 sm:py-20">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
              {home("templatesEyebrow")}
            </p>
            <h2
              id="templates-title"
              className="mt-3 font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl"
            >
              {home("templatesTitle")}
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-ink-700 sm:text-base">
              {home("templatesIntro")}
            </p>
          </div>

          <div className="mt-10">
            {catalogError || !shelf ? (
              <ApiErrorState />
            ) : (
              <TemplateBrowser
                groups={groups}
                initialItems={shelf.items}
                customItems={shelf.customItems}
                initialGroupSlug={selected.groupSlug}
                initialSubSlug={selected.subSlug}
                currency={settings.currency.code}
                locale={settings.currency.locale}
              />
            )}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="highlights-title"
        className="mx-auto max-w-7xl px-gutter py-16 sm:py-20"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
              {home("highlightsEyebrow")}
            </p>
            <h2
              id="highlights-title"
              className="mt-3 max-w-xl font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl"
            >
              {home("highlightsTitle")}
            </h2>
          </div>
          <p className="max-w-sm text-sm leading-relaxed text-ink-600">{home("customNote")}</p>
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {highlights.map((highlight, index) => (
            <article
              key={highlight.title}
              className="rounded-xl border border-line bg-surface-raised p-6 shadow-soft sm:p-8"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-100 font-serif text-lg font-semibold text-brand-800">
                {index + 1}
              </span>
              <h3 className="mt-6 font-serif text-2xl font-semibold text-ink-950">
                {home(highlight.title)}
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-ink-700">{home(highlight.body)}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
