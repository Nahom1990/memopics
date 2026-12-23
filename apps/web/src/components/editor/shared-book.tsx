"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";

import type { PhotoBookDocument } from "@photobook/document";

import { useCopy } from "@/components/client-copy";

function SharedPreviewLoading() {
  const t = useCopy("editor");
  return (
    <div
      role="status"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-ink-950/80 text-sm font-semibold text-cream"
    >
      {t("previewLoading")}
    </div>
  );
}

const BookViewer = dynamic(
  () => import("@/components/book-viewer/book-viewer").then((module) => module.BookViewer),
  { ssr: false, loading: () => <SharedPreviewLoading /> },
);

export function SharedBook({
  title,
  document,
  photos,
  expiresAt,
}: {
  title: string;
  document: PhotoBookDocument;
  photos: Array<{ id: string; url: string }>;
  expiresAt: string;
}) {
  const map = useMemo(
    () => Object.fromEntries(photos.map((photo) => [photo.id, photo.url])),
    [photos],
  );
  return (
    <BookViewer
      document={document}
      photos={map}
      title={title}
      onClose={() => {
        window.location.assign("/");
      }}
      footer={<span>Expires {new Date(expiresAt).toLocaleDateString()}</span>}
    />
  );
}
