"use client";

import { Button } from "@photobook/ui";
import { useEffect } from "react";

import { ButtonLink } from "@/components/button-link";
import { useCopy } from "@/components/client-copy";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useCopy("errors");

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-start px-gutter py-20 sm:py-28">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
        {t("eyebrow")}
      </p>
      <h1 className="mt-4 font-serif text-4xl font-semibold text-ink-950 sm:text-5xl">
        {t("title")}
      </h1>
      <p className="mt-4 max-w-prose text-base leading-relaxed text-ink-700">{t("body")}</p>
      <div className="mt-7 flex flex-wrap gap-3">
        <Button onClick={reset}>{t("retry")}</Button>
        <ButtonLink href="/" variant="secondary">
          {t("home")}
        </ButtonLink>
      </div>
    </div>
  );
}
