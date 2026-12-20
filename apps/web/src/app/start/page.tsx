import { ArrowRightIcon } from "@photobook/ui";
import {
  defaultProductConfig,
  effectivePageLimits,
  getBinding,
  type ProductConfig,
  type ProductRules,
} from "@photobook/projects";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { ProjectConfigurator } from "@/components/start/project-configurator";
import { ButtonLink } from "@/components/button-link";
import { fetchTemplate } from "@/lib/catalog-service";
import { parseTemplatePrintDetails } from "@/lib/catalog-types";
import { loadPrintCatalogState } from "@/lib/print-rules-server";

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

  const state = await loadPrintCatalogState();
  const { rules, availability } = state;
  const allowedSizes = template.availableSizes?.map((size) => size.key);
  const allowed = (sizeKey: string) => !allowedSizes || allowedSizes.includes(sizeKey);
  let initialConfig = defaultProductConfig(parseTemplatePrintDetails(template.metadata), rules);
  if (
    !allowed(initialConfig.size) ||
    !availability[`${initialConfig.size}|${initialConfig.binding}|${initialConfig.cover}`]
  ) {
    const candidateSizes = rules.sizes
      .filter((size) => size.enabled && allowed(size.key))
      .sort((left, right) => left.sortOrder - right.sortOrder);
    const candidate = candidateSizes
      .flatMap((size) => size.allowedBindings.map((binding) => ({ size: size.key, binding })))
      .map(({ size, binding }) => ({
        size,
        binding,
        cover:
          rules.covers.find(
            (entry) =>
              entry.allowedBindings.includes(binding) &&
              availability[`${size}|${binding}|${entry.key}`],
          )?.key ?? "softcover",
      }))
      .find((entry) => availability[`${entry.size}|${entry.binding}|${entry.cover}`]);
    if (candidate) {
      const bindingRule = getBinding(candidate.binding, rules);
      const limits = effectivePageLimits(
        rules.sizes.find((size) => size.key === candidate.size)!,
        bindingRule,
      );
      initialConfig = {
        size: candidate.size,
        binding: candidate.binding,
        cover: candidate.cover,
        pageCount: limits.minPages,
      } satisfies ProductConfig;
    }
  }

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
            priceFromMinor: template.priceFromMinor,
            currency: template.currency,
          }}
          rules={state.publicRules as unknown as ProductRules}
          initialConfig={initialConfig}
          availability={availability}
          allowedSizes={allowedSizes}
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
