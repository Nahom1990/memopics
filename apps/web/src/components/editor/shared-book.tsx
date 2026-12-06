"use client";

import { useMemo } from "react";

import type { PhotoBookDocument } from "@photobook/document";

import { BookPreview } from "./book-preview";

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
    <BookPreview
      document={document}
      photos={map}
      title={title}
      startClosed
      onClose={() => {
        window.location.assign("/");
      }}
      footer={<span>Expires {new Date(expiresAt).toLocaleDateString()}</span>}
    />
  );
}
