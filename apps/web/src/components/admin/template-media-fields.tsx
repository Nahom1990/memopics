"use client";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@photobook/ui";
import { useMemo, useState } from "react";

import type { TemplateAsset, TemplateGalleryAsset } from "@/lib/admin-template-api";

import { AssetUploadButton } from "./asset-upload-dialog";

function imageUrl(asset: TemplateAsset | undefined, fallback?: string | null): string | null {
  if (!asset) return fallback ?? null;
  return asset.cardUrl || asset.previewUrl || asset.thumbUrl || asset.url || fallback || null;
}

export function TemplateMediaFields({
  assets: initialAssets,
  initialCoverAssetId,
  initialCoverAlt,
  initialCoverFocusX,
  initialCoverFocusY,
  initialGalleryAssets,
  legacyCoverUrl,
}: {
  assets: TemplateAsset[];
  initialCoverAssetId: string | null;
  initialCoverAlt: string | null;
  initialCoverFocusX: number;
  initialCoverFocusY: number;
  initialGalleryAssets: TemplateGalleryAsset[];
  legacyCoverUrl?: string;
}) {
  const [assets, setAssets] = useState(initialAssets);
  const [coverAssetId, setCoverAssetId] = useState(initialCoverAssetId);
  const [coverAlt, setCoverAlt] = useState(initialCoverAlt ?? "");
  const [focusX, setFocusX] = useState(initialCoverFocusX);
  const [focusY, setFocusY] = useState(initialCoverFocusY);
  const [gallery, setGallery] = useState(initialGalleryAssets);
  const [picker, setPicker] = useState<"cover" | "gallery" | null>(null);
  const [pickerSelection, setPickerSelection] = useState<string[]>([]);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const byId = useMemo(() => new Map(assets.map((asset) => [asset.id, asset])), [assets]);
  const mediaAssets = useMemo(
    () =>
      assets.filter(
        (asset) =>
          asset.isActive &&
          asset.processingState !== "failed" &&
          ["sample_photo", "cover_image"].includes(asset.kind),
      ),
    [assets],
  );
  const coverAsset = coverAssetId ? byId.get(coverAssetId) : undefined;
  const coverPreview = imageUrl(coverAsset, legacyCoverUrl);
  const pickerIds = new Set(pickerSelection);

  function addUploaded(asset: TemplateAsset) {
    setAssets((current) => [asset, ...current.filter((entry) => entry.id !== asset.id)]);
    if (picker === "cover") setCoverAssetId(asset.id);
    if (picker === "gallery") {
      setGallery((current) =>
        current.some((entry) => entry.assetId === asset.id)
          ? current
          : [...current, { assetId: asset.id, alt: asset.name, focusX: 50, focusY: 50 }],
      );
    }
  }

  function openPicker(mode: "cover" | "gallery") {
    setPicker(mode);
    setPickerSelection(mode === "cover" ? (coverAssetId ? [coverAssetId] : []) : []);
  }

  function applyPicker() {
    if (picker === "cover") {
      const id = pickerSelection[0];
      if (id) {
        const asset = byId.get(id);
        setCoverAssetId(id);
        setCoverAlt((current) => current || asset?.name || "");
      }
    } else if (picker === "gallery") {
      setGallery((current) => {
        const existing = new Map(current.map((entry) => [entry.assetId, entry]));
        return pickerSelection.map((id) => {
          const previous = existing.get(id);
          return previous ?? { assetId: id, alt: byId.get(id)?.name ?? "", focusX: 50, focusY: 50 };
        });
      });
    }
    setPicker(null);
  }

  function togglePicker(id: string) {
    setPickerSelection((current) =>
      picker === "cover"
        ? [id]
        : current.includes(id)
          ? current.filter((entry) => entry !== id)
          : [...current, id],
    );
  }

  function updateAlt(assetId: string, alt: string) {
    setGallery((current) =>
      current.map((entry) => (entry.assetId === assetId ? { ...entry, alt } : entry)),
    );
  }

  function move(assetId: string, direction: -1 | 1) {
    setGallery((current) => {
      const index = current.findIndex((entry) => entry.assetId === assetId);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= current.length) return current;
      const copy = [...current];
      const [item] = copy.splice(index, 1);
      if (item) copy.splice(next, 0, item);
      return copy;
    });
  }

  function dropOn(targetId: string) {
    if (!draggingId || draggingId === targetId) return;
    setGallery((current) => {
      const from = current.findIndex((entry) => entry.assetId === draggingId);
      const to = current.findIndex((entry) => entry.assetId === targetId);
      if (from < 0 || to < 0) return current;
      const copy = [...current];
      const [item] = copy.splice(from, 1);
      if (item) copy.splice(to, 0, item);
      return copy;
    });
    setDraggingId(null);
  }

  return (
    <div className="space-y-5">
      <input type="hidden" name="coverAssetId" value={coverAssetId ?? ""} />
      <input type="hidden" name="coverAlt" value={coverAlt} />
      <input type="hidden" name="coverFocusX" value={focusX} />
      <input type="hidden" name="coverFocusY" value={focusY} />
      <input type="hidden" name="galleryAssets" value={JSON.stringify(gallery)} />

      <section className="rounded-lg border border-line p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink-950">Cover image</h2>
            <p className="mt-1 text-xs text-ink-600">
              Chooses a licensed asset-library record. Card, detail and social derivatives are
              generated automatically. The focus point controls the crop.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => openPicker("cover")}>
              {coverAssetId ? "Change cover" : "Choose cover"}
            </Button>
            <AssetUploadButton
              defaultKind="cover_image"
              fixedKind="cover_image"
              label="Upload cover"
              title="Upload a cover image"
              onCompleted={(asset) => {
                addUploaded(asset);
                setCoverAssetId(asset.id);
                setCoverAlt((current) => current || asset.name);
              }}
            />
            {coverAssetId ? (
              <Button type="button" variant="ghost" onClick={() => setCoverAssetId(null)}>
                Clear
              </Button>
            ) : null}
          </div>
        </div>

        {coverPreview ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-[14rem_minmax(0,1fr)]">
            <div className="relative aspect-[4/5] overflow-hidden rounded-lg border border-line bg-surface-muted">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={coverPreview}
                alt={coverAlt || "Template cover"}
                className="h-full w-full object-cover"
                style={{ objectPosition: `${focusX}% ${focusY}%` }}
              />
            </div>
            <div className="space-y-3">
              <label className="block text-sm font-medium text-ink-800">
                Cover alt text (required for publishing)
                <input
                  value={coverAlt}
                  onChange={(event) => setCoverAlt(event.target.value)}
                  maxLength={300}
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-ink-700">
                Focus X: {focusX}%
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={focusX}
                  onChange={(event) => setFocusX(Number(event.target.value))}
                  className="mt-1 w-full"
                />
              </label>
              <label className="block text-xs font-medium text-ink-700">
                Focus Y: {focusY}%
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={focusY}
                  onChange={(event) => setFocusY(Number(event.target.value))}
                  className="mt-1 w-full"
                />
              </label>
              {coverAsset ? (
                <p className="text-xs text-ink-600">
                  {coverAsset.name} · {coverAsset.licence}
                  {!coverAsset.publicUse ? " · not cleared for public use" : ""}
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="mt-3 rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
            No cover asset selected. Upload or choose a licensed image from the library.
          </p>
        )}
      </section>

      <section className="rounded-lg border border-line p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink-950">Gallery</h2>
            <p className="mt-1 text-xs text-ink-600">
              Drag to reorder. Every gallery image needs alt text and becomes a licensed
              asset-library record used by publish checks.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => openPicker("gallery")}>
              Manage gallery
            </Button>
            <AssetUploadButton
              defaultKind="sample_photo"
              fixedKind="sample_photo"
              label="Upload gallery images"
              title="Upload gallery images"
              onCompleted={addUploaded}
            />
          </div>
        </div>

        {gallery.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
            No gallery images yet.
          </p>
        ) : (
          <ol className="mt-4 grid gap-3 sm:grid-cols-2">
            {gallery.map((entry, index) => {
              const asset = byId.get(entry.assetId);
              return (
                <li
                  key={entry.assetId}
                  draggable
                  onDragStart={() => setDraggingId(entry.assetId)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => dropOn(entry.assetId)}
                  onDragEnd={() => setDraggingId(null)}
                  className={`rounded-lg border p-3 ${
                    draggingId === entry.assetId ? "border-brand-700 opacity-70" : "border-line"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-1 cursor-grab text-lg text-ink-400" aria-hidden>
                      ⠿
                    </span>
                    <span className="block h-20 w-16 shrink-0 overflow-hidden rounded-md border border-line bg-surface-muted">
                      {imageUrl(asset) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={imageUrl(asset) ?? ""}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                    </span>
                    <div className="min-w-0 flex-1">
                      <label className="block text-xs font-medium text-ink-700">
                        Alt text for image {index + 1}
                        <input
                          required
                          value={entry.alt}
                          onChange={(event) => updateAlt(entry.assetId, event.target.value)}
                          maxLength={300}
                          className="mt-1 min-h-9 w-full rounded-md border border-line bg-white px-2 text-sm"
                        />
                      </label>
                      <p className="mt-1 truncate text-[11px] text-ink-500">
                        {asset?.name ?? "Missing asset"} · {asset?.licence ?? "no licence"}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => move(entry.assetId, -1)}
                          disabled={index === 0}
                          className="rounded border border-line px-2 py-1 text-[11px] disabled:opacity-40"
                        >
                          Move up
                        </button>
                        <button
                          type="button"
                          onClick={() => move(entry.assetId, 1)}
                          disabled={index === gallery.length - 1}
                          className="rounded border border-line px-2 py-1 text-[11px] disabled:opacity-40"
                        >
                          Move down
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setGallery((current) =>
                              current.filter((item) => item.assetId !== entry.assetId),
                            )
                          }
                          className="rounded border border-red-200 px-2 py-1 text-[11px] text-red-800"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <Dialog open={picker !== null} onOpenChange={(open) => (open ? null : setPicker(null))}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {picker === "cover" ? "Choose cover image" : "Choose gallery images"}
            </DialogTitle>
            <DialogDescription>
              Only active asset-library images are shown. Uploads appear here immediately and are
              processed before derivatives are ready.
            </DialogDescription>
          </DialogHeader>
          {mediaAssets.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
              No image assets yet. Use the upload button to add licensed files.
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {mediaAssets.map((asset) => {
                const selected = pickerIds.has(asset.id);
                return (
                  <li key={asset.id}>
                    <button
                      type="button"
                      onClick={() => togglePicker(asset.id)}
                      className={`block w-full overflow-hidden rounded-lg border text-left ${
                        selected ? "border-brand-700 ring-2 ring-brand-200" : "border-line"
                      }`}
                    >
                      <span className="block aspect-square bg-surface-muted">
                        {imageUrl(asset) ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={imageUrl(asset) ?? ""}
                            alt={asset.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="flex h-full items-center justify-center text-xs text-ink-500">
                            Processing…
                          </span>
                        )}
                      </span>
                      <span className="block p-2">
                        <span className="block truncate text-xs font-semibold text-ink-950">
                          {asset.name}
                        </span>
                        <span className="block truncate text-[10px] text-ink-600">
                          {asset.kind.replace("_", " ")} · {asset.licence}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <DialogFooter>
            <span className="mr-auto text-xs text-ink-600">{pickerSelection.length} selected</span>
            <Button type="button" variant="ghost" onClick={() => setPicker(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={applyPicker}
              disabled={
                picker === "cover" ? pickerSelection.length !== 1 : pickerSelection.length === 0
              }
            >
              Apply selection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
