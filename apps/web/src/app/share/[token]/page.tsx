import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { SharedBook } from "@/components/editor/shared-book";
import { serverEnv, publicEnv } from "@/env";
import { migrateDocument } from "@photobook/document";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Shared photo book",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

interface SharedPayload {
  title: string;
  expiresAt: string;
  document: unknown;
  photos: Array<{ id: string; url: string }>;
}

function publicDocument(input: unknown) {
  const raw = input as Record<string, unknown>;
  const assets = raw.assets && typeof raw.assets === "object" ? raw.assets : {};
  const safeAssets = Object.fromEntries(
    Object.entries(assets as Record<string, unknown>).map(([id, value]) => [
      id,
      {
        originalKey: "",
        editKey: "",
        ...(value && typeof value === "object" ? (value as Record<string, unknown>) : {}),
      },
    ]),
  );
  return migrateDocument({ ...raw, assets: safeAssets });
}

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslations("editor");
  const base = (serverEnv.API_INTERNAL_URL ?? publicEnv.NEXT_PUBLIC_API_URL).replace(/\/$/, "");
  let payload: SharedPayload | null = null;
  try {
    const response = await fetch(`${base}/v1/share/${encodeURIComponent(token)}`, {
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    if (response.ok) payload = (await response.json()) as SharedPayload;
  } catch {
    payload = null;
  }

  if (!payload) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-5 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Luma</p>
        <h1 className="mt-3 font-serif text-2xl font-semibold text-ink-950">
          {t("shareUnavailableTitle")}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-700">{t("shareUnavailableBody")}</p>
      </div>
    );
  }

  return (
    <SharedBook
      title={payload.title}
      document={publicDocument(payload.document)}
      photos={payload.photos}
      expiresAt={payload.expiresAt}
    />
  );
}
