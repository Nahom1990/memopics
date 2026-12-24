import { getProductRules } from "@photobook/projects";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { AccountTabs } from "@/components/orders/order-ui";
import { ProjectsList } from "@/components/projects/projects-list";

export const metadata: Metadata = {
  title: "My projects",
  robots: { index: false, follow: false },
};

export default async function ProjectsPage() {
  const t = await getTranslations("projects");
  return (
    <div className="mx-auto max-w-7xl px-gutter py-10 sm:py-16">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
          {t("eyebrow")}
        </p>
        <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight text-ink-950 sm:text-5xl">
          {t("title")}
        </h1>
        <p className="mt-4 text-base leading-relaxed text-ink-700">{t("body")}</p>
      </div>
      <AccountTabs />
      <ProjectsList minimum={getProductRules().upload.minPhotos} />
    </div>
  );
}
