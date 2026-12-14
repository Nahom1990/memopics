"use client";

import { fillTemplateDocument, migrateDocument } from "@photobook/document";
import { Button } from "@photobook/ui";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";

const BookPreview = dynamic(
  () => import("@/components/editor/book-preview").then((module) => module.BookPreview),
  { ssr: false },
);

export function PublishedTemplatePreview({
  document,
  version,
  publishedAt,
  name,
  initialOpen = false,
}: {
  document: Record<string, unknown>;
  version: number;
  publishedAt: string | null;
  name: string;
  initialOpen?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const parsed = useMemo(() => {
    try {
      const base = migrateDocument(document);
      return fillTemplateDocument(base, {
        projectId: `template-preview:${base.template?.id ?? "template"}`,
        title: name,
        config: {
          size: base.product.size,
          binding: base.product.binding,
          cover: base.product.coverType,
          pageCount: base.product.pageCount,
        },
        photos: [],
        templateVersion: version,
        now: publishedAt ?? "1970-01-01T00:00:00.000Z",
      });
    } catch {
      return null;
    }
  }, [document, name, publishedAt, version]);
  if (!parsed) return null;

  return (
    <>
      <Button type="button" variant="secondary" size="lg" onClick={() => setOpen(true)}>
        Flip through published v{version}
      </Button>
      {open ? (
        <BookPreview
          document={parsed}
          photos={{}}
          title={`${name} · published v${version}`}
          onClose={() => setOpen(false)}
          storefront
        />
      ) : null}
    </>
  );
}
