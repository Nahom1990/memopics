"use client";

import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from "@photobook/ui";
import Image from "next/image";
import { useEffect } from "react";

import { BLUR_DATA_URL } from "@/lib/catalog-types";

export function TemplateGalleryModal({
  images,
  name,
  index,
  onIndexChange,
  onClose,
}: {
  images: string[];
  name: string;
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const current = images[Math.min(index, images.length - 1)] ?? images[0]!;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        onIndexChange((index + 1) % images.length);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        onIndexChange((index - 1 + images.length) % images.length);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [images.length, index, onIndexChange]);

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[94vh] w-[min(96vw,1100px)] overflow-y-auto p-3 sm:p-4">
        <DialogHeader className="sr-only">
          <DialogTitle>{name} gallery</DialogTitle>
        </DialogHeader>
        <div className="relative mx-auto aspect-[4/5] w-full max-w-3xl overflow-hidden rounded-lg bg-paper">
          <Image
            src={current}
            alt={`${name} gallery image ${index + 1} of ${images.length}`}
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
            onClick={() => onIndexChange((index - 1 + images.length) % images.length)}
            aria-label="Previous gallery image"
          >
            ← Previous
          </Button>
          <p className="text-sm text-ink-700" role="status" aria-live="polite">
            {index + 1} of {images.length}
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onIndexChange((index + 1) % images.length)}
            aria-label="Next gallery image"
          >
            Next →
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
