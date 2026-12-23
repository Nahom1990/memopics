"use client";

import { Button } from "@photobook/ui";
import Image from "next/image";
import { useState, type ComponentType } from "react";

import { BLUR_DATA_URL } from "@/lib/catalog-types";

type PreviewProps = {
  document: Record<string, unknown>;
  photos: Record<string, string>;
  version: number;
  publishedAt: string | null;
  name: string;
  initialOpen?: boolean;
};

export function PublishedTemplatePreview(props: PreviewProps) {
  const [Preview, setPreview] = useState<ComponentType<PreviewProps> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  async function loadPreview() {
    setLoading(true);
    setError(false);
    try {
      const previewModule = await import("./template-published-preview");
      setPreview(() => previewModule.PublishedTemplatePreview);
    } catch {
      setError(true);
      setLoading(false);
    }
  }

  if (Preview) return <Preview {...props} initialOpen />;

  return (
    <Button
      type="button"
      variant="secondary"
      size="lg"
      onClick={() => void loadPreview()}
      disabled={loading}
      aria-describedby={error ? "template-preview-error" : undefined}
    >
      {loading
        ? "Loading preview…"
        : error
          ? "Preview unavailable"
          : `Flip through published v${props.version}`}
    </Button>
  );
}

type GalleryModalProps = {
  images: string[];
  name: string;
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
};

export function TemplateGallery({ images, name }: { images: string[]; name: string }) {
  const gallery = images.length > 0 ? images : ["/templates/custom-blank-classic.webp"];
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [Modal, setModal] = useState<ComponentType<GalleryModalProps> | null>(null);
  const current = gallery[Math.min(index, gallery.length - 1)] ?? gallery[0]!;

  async function openGallery() {
    setOpen(true);
    if (Modal) return;
    try {
      const galleryModule = await import("./template-gallery-modal");
      setModal(() => galleryModule.TemplateGalleryModal);
    } catch {
      setOpen(false);
    }
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => void openGallery()}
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

      {open && Modal ? (
        <Modal
          images={gallery}
          name={name}
          index={index}
          onIndexChange={setIndex}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}
