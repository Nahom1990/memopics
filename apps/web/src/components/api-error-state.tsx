import { getTranslations } from "next-intl/server";

import { RetryButton } from "./retry-button";

export async function ApiErrorState({ compact = false }: { compact?: boolean }) {
  const t = await getTranslations("catalog");
  return (
    <div
      className={`rounded-xl border border-line bg-surface-raised px-6 py-10 text-center shadow-soft ${compact ? "" : "sm:px-10 sm:py-16"}`}
      role="alert"
    >
      <p className="font-serif text-2xl font-semibold text-ink-950">{t("errorTitle")}</p>
      <p className="mx-auto mt-2 max-w-prose text-sm leading-relaxed text-ink-700">
        {t("errorBody")}
      </p>
      <div className="mt-6 flex justify-center">
        <RetryButton label={t("retry")} />
      </div>
    </div>
  );
}
