"use client";

import { useCopy } from "@/components/client-copy";

export function EditorLoading({ label }: { label?: string }) {
  const t = useCopy("editor");

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-surface-warm">
      <div className="text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-100 font-serif text-2xl font-semibold text-brand-800">
          L
        </div>
        <p className="mt-4 text-sm font-medium text-ink-700">{label ?? t("preparing")}</p>
        <div className="mt-4 h-1.5 w-48 overflow-hidden rounded-full bg-surface-muted">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-brand-600 motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  );
}
