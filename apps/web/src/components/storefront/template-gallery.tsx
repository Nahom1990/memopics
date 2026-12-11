"use client";

import { fillTemplateDocument, migrateDocument } from "@photobook/document";
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from "@photobook/ui";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";

import { BLUR_DATA_URL } from "@/lib/catalog-types";

const BookPreview = dynamic(
  () => import("@/components/editor/book-preview").then((module) => module.BookPreview),
  { ssr: false },
);

export function TemplateGallery({ images, name }: { images: string[]; name: string }) {
  const gallery = images.length > 0 ? images : ["/templates/custom-blank-classic.webp"];
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const current = gallery[Math.min(index, gallery.length - 1)] ?? gallery[0]!;

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        setIndex((value) => (value + 1) % gallery.length);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        setIndex((value) => (value - 1 + gallery.length) % gallery.length);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gallery.length, open]);

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group relative block aspect-[4/5] w-full overflow-hidden rounded-xl border border-line bg-paper shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        aria-label={`Open ${name} gallery preview. View gallery · ${index + 1}/${gallery.length}`}
      >
        <Image
          src={current}
          alt={`${name} preview ${index + 1} of ${gallery.length}`}
          fill
          priority
          fetchPriority="high"
          sizes="(min-width: 1024px) 52vw, 92vw"
          placeholder="blur"
          blurDataURL={BLUR_DATA_URL}
          className="object-cover transition-transform duration-500 group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
        <span className="absolute bottom-3 right-3 rounded-full bg-ink-950/80 px-3 py-1 text-xs font-semibold text-cream">
          View gallery · {index + 1}/{gallery.length}
        </span>
      </button>
      {gallery.length > 1 ? (
        <div className="grid grid-cols-3 gap-3" aria-label={`${name} gallery thumbnails`}>
          {gallery.map((image, imageIndex) => (
            <button
              key={`${image}-${imageIndex}`}
              type="button"
              onClick={() => setIndex(imageIndex)}
              aria-pressed={imageIndex === index}
              aria-label={`Show ${name} image ${imageIndex + 1}`}
              className={`relative aspect-[4/5] overflow-hidden rounded-lg border bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                imageIndex === index ? "border-brand-600 ring-1 ring-brand-600" : "border-line"
              }`}
            >
              <Image
                src={image}
                alt=""
                fill
                sizes="(min-width: 1024px) 17vw, 30vw"
                placeholder="blur"
                blurDataURL={BLUR_DATA_URL}
                className="object-cover"
              />
            </button>
          ))}
        </div>
      ) : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[94vh] w-[min(96vw,1100px)] overflow-y-auto p-3 sm:p-4">
          <DialogHeader className="sr-only">
            <DialogTitle>{name} gallery</DialogTitle>
          </DialogHeader>
          <div className="relative mx-auto aspect-[4/5] w-full max-w-3xl overflow-hidden rounded-lg bg-paper">
            <Image
              src={current}
              alt={`${name} gallery image ${index + 1} of ${gallery.length}`}
              fill
              sizes="90vw"
              placeholder="blur"
              blurDataURL={BLUR_DATA_URL}
              className="object-contain"
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIndex((value) => (value - 1 + gallery.length) % gallery.length)}
              aria-label="Previous gallery image"
            >
              ← Previous
            </Button>
            <p className="text-sm text-ink-700" role="status" aria-live="polite">
              {index + 1} of {gallery.length}
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIndex((value) => (value + 1) % gallery.length)}
              aria-label="Next gallery image"
            >
              Next →
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function PublishedTemplatePreview({
  document,
  version,
  publishedAt,
  name,
}: {
  document: Record<string, unknown>;
  version: number;
  publishedAt: string | null;
  name: string;
}) {
  const [open, setOpen] = useState(false);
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
        />
      ) : null}
    </>
  );
}
