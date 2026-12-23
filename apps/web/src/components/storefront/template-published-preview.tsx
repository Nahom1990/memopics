"use client";

import {
  migrateDocument,
  prepareTemplatePreviewDocument,
  type PhotoBookDocument,
} from "@photobook/document";
import { Button } from "@photobook/ui";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";

import { documentFontFaceCss, loadDocumentFonts } from "@/components/editor/editor-fonts";

const BookViewer = dynamic(
  () => import("@/components/book-viewer/book-viewer").then((module) => module.BookViewer),
  { ssr: false },
);

function usePreviewFonts(document: PhotoBookDocument | null) {
  const css = useMemo(() => (document ? documentFontFaceCss(document) : ""), [document]);
  const [readyFor, setReadyFor] = useState<PhotoBookDocument | null>(null);

  useEffect(() => {
    if (!document) return;
    let cancelled = false;
    void loadDocumentFonts(document).then(() => {
      if (!cancelled) setReadyFor(document);
    });
    return () => {
      cancelled = true;
    };
  }, [document]);

  return { css, ready: Boolean(document) && readyFor === document };
}

export function PublishedTemplatePreview({
  document,
  photos = {},
  version,
  publishedAt,
  name,
  initialOpen = false,
}: {
  document: Record<string, unknown>;
  photos?: Record<string, string>;
  version: number;
  publishedAt: string | null;
  name: string;
  initialOpen?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const parsed = useMemo(() => {
    try {
      const base = migrateDocument(document);
      return prepareTemplatePreviewDocument(base, {
        title: name,
        templateVersion: version,
        now: publishedAt ?? "1970-01-01T00:00:00.000Z",
      });
    } catch {
      return null;
    }
  }, [document, name, publishedAt, version]);
  const { css, ready } = usePreviewFonts(parsed);
  if (!parsed) return null;

  return (
    <>
      <style data-template-preview-fonts>{css}</style>
      <Button
        type="button"
        variant="secondary"
        size="lg"
        disabled={open && !ready}
        onClick={() => setOpen(true)}
      >
        {open && !ready ? "Loading preview…" : `Flip through published v${version}`}
      </Button>
      {open && ready ? (
        <BookViewer
          document={parsed}
          photos={photos}
          title={`${name} · published v${version}`}
          onClose={() => setOpen(false)}
          storefront
        />
      ) : null}
    </>
  );
}
