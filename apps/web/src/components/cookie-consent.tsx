"use client";

import { Button } from "@photobook/ui";
import Link from "next/link";
import { useCallback, useState, useSyncExternalStore } from "react";

import { useCopy } from "./client-copy";

const STORAGE_KEY = "luma.cookie-consent";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

function getSnapshot() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === null;
  } catch {
    return true;
  }
}

function getServerSnapshot() {
  return false;
}

export function CookieConsent() {
  const t = useCopy("consent");
  const hasNoStoredConsent = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [dismissed, setDismissed] = useState(false);

  const accept = useCallback(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, "essential");
    } catch {
      // Storage can be unavailable in private modes; dismissing still works this visit.
    }
    setDismissed(true);
  }, []);

  if (!hasNoStoredConsent || dismissed) {
    return null;
  }

  return (
    <aside
      aria-label={t("title")}
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-3xl rounded-xl border border-line bg-surface-raised p-4 shadow-lift sm:inset-x-6 sm:bottom-6 sm:p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="font-serif text-lg font-semibold text-ink-950">{t("title")}</p>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-700">{t("body")}</p>
          <Link
            href="/legal/cookies"
            className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline decoration-brand-300 underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          >
            {t("policy")}
          </Link>
        </div>
        <Button onClick={accept} className="shrink-0">
          {t("accept")}
        </Button>
      </div>
    </aside>
  );
}
