import { ArrowRightIcon } from "@photobook/ui";
import { defaultProductConfig, defaultProductRules } from "@photobook/projects";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { ProjectConfigurator } from "@/components/start/project-configurator";
import { ButtonLink } from "@/components/button-link";
import { fetchTemplate } from "@/lib/catalog-service";
import { parseTemplatePrintDetails } from "@/lib/catalog-types";

export const metadata: Metadata = {
  title: "Start designing",
  robots: { index: false, follow: false },
};

interface StartPageProps {
  searchParams: Promise<{ template?: string }>;
}

export default async function StartPage({ searchParams }: StartPageProps) {
  const [{ template: requestedSlug }, t] = await Promise.all([
    searchParams,
    getTranslations("start"),
  ]);
  const slug = requestedSlug ?? "custom-blank-classic";
  const template = await fetchTemplate(slug).catch(() => null);

  if (!template) {
    return (
      <div className="mx-auto max-w-3xl px-gutter py-16 sm:py-24">
        <div className="rounded-2xl border border-line bg-surface-raised p-8 text-center shadow-soft">
          <h1 className="font-serif text-3xl font-semibold text-ink-950">{t("notFoundTitle")}</h1>
          <p className="mx-auto mt-3 max-w-prose text-sm leading-relaxed text-ink-700">
            {t("notFoundBody")}
          </p>
          <div className="mt-6 flex justify-center">
            <ButtonLink href="/#templates" variant="secondary">
              {t("back")}
            </ButtonLink>
          </div>
        </div>
      </div>
    );
  }

  const initialConfig = defaultProductConfig(
    parseTemplatePrintDetails(template.metadata),
    defaultProductRules,
  );

  return (
    <div className="mx-auto max-w-7xl px-gutter py-10 sm:py-16">
      <nav aria-label={t("stepsLabel")} className="mb-8">
        <ol className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          <li className="flex items-center gap-2 font-semibold text-ink-950" aria-current="step">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white">
              1
            </span>
            {t("stepConfig")}
          </li>
          <li className="flex items-center gap-2 text-ink-500">
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface-raised text-xs font-semibold">
              2
            </span>
            {t("stepPhotos")}
          </li>
          <li className="flex items-center gap-2 text-ink-500">
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface-raised text-xs font-semibold">
              3
            </span>
            {t("stepMode")}
          </li>
        </ol>
      </nav>

      <div className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
          {t("eyebrow")}
        </p>
        <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl">
          {t("title", { template: template.name })}
        </h1>
        <p className="mt-4 text-base leading-relaxed text-ink-700">{t("body")}</p>
      </div>

      <div className="mt-8">
        <ProjectConfigurator
          template={{
            slug: template.slug,
            name: template.name,
            description: template.description,
            coverImageUrl: template.coverImageUrl,
          }}
          rules={defaultProductRules}
          initialConfig={initialConfig}
        />
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-4">
        <ButtonLink href={`/templates/${template.slug}`} variant="ghost" size="sm">
          {t("viewTemplate")}
        </ButtonLink>
        <ButtonLink href="/#templates" variant="ghost" size="sm">
          {t("browse")}
          <ArrowRightIcon className="h-4 w-4" />
        </ButtonLink>
      </div>
    </div>
  );
}
