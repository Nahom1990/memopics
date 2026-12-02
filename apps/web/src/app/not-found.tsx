import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { ButtonLink } from "@/components/button-link";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

export default async function NotFoundPage() {
  const t = await getTranslations("errors");
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-start px-gutter py-20 sm:py-28">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
        {t("notFoundEyebrow")}
      </p>
      <h1 className="mt-4 font-serif text-4xl font-semibold text-ink-950 sm:text-5xl">
        {t("notFoundTitle")}
      </h1>
      <p className="mt-4 max-w-prose text-base leading-relaxed text-ink-700">{t("notFoundBody")}</p>
      <ButtonLink href="/" className="mt-7">
        {t("home")}
      </ButtonLink>
    </div>
  );
}
