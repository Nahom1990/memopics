"use client";

import { getProductRules, getSize } from "@photobook/projects";
import { useCallback, useRef, useState } from "react";

import { useEditorStore } from "@/components/editor/editor-store";
import { fetchAdminAsset, type TemplateAsset } from "@/lib/admin-template-api";

import { AssetUploadButton } from "./asset-upload-dialog";
import { templateAssetPreviewItem } from "@/components/editor/photo-preview-data";
import { PhotoPreviewButton, PhotoPreviewProvider } from "@/components/editor/photo-preview";

function sampleState(state: TemplateAsset["processingState"]): string {
  switch (state) {
    case "ready":
      return "Ready";
    case "processing":
    case "uploading":
      return "Processing";
    default:
      return "Failed";
  }
}

export function TemplateSamplePanel({
  assets,
  onUploaded,
}: {
  assets: TemplateAsset[];
  onUploaded: (asset: TemplateAsset) => void;
}) {
  const addPhoto = useEditorStore((state) => state.addPhoto);
  const placeSample = useEditorStore((state) => state.placeSampleInSelectedSlot);
  const document = useEditorStore((state) => state.document);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const [filter, setFilter] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const dpiRules = getProductRules().dpi;
  const sizeKey = document?.product.size ?? "20x20";
  const sizeLabel = (() => {
    if (document?.product.sizeLabel) return document.product.sizeLabel;
    try {
      return getSize(sizeKey).label;
    } catch {
      return sizeKey;
    }
  })();
  const refreshPreview = useCallback(async (id: string) => {
    const { asset } = await fetchAdminAsset(id);
    return { previewUrl: asset.previewUrl, thumbUrl: asset.thumbUrl };
  }, []);
  const selectedSlotId = (() => {
    if (!document || selectedIds.length !== 1) return null;
    const element = [document.cover, ...document.spreads]
      .flatMap((spread) => spread.elements)
      .find((entry) => entry.id === selectedIds[0]);
    return element?.type === "photo-frame" && element.templateSlot === "photo" ? element.id : null;
  })();

  const samples = assets.filter(
    (asset) =>
      asset.kind === "sample_photo" &&
      asset.isActive &&
      (!filter.trim() ||
        `${asset.name} ${asset.tags.join(" ")}`
          .toLowerCase()
          .includes(filter.trim().toLowerCase())),
  );

  return (
    <PhotoPreviewProvider
      panelRef={panelRef}
      currentSizeKey={sizeKey}
      currentSizeLabel={sizeLabel}
      dpiGood={dpiRules.good}
      dpiCaution={dpiRules.caution}
      refreshItem={refreshPreview}
    >
      <div ref={panelRef} className="flex min-h-0 flex-1 flex-col">
        <div className="border-b border-line px-3 py-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-serif text-lg font-semibold text-ink-950">Sample photos</h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-600">
                Licensed template samples only. They demonstrate slots to customers and never appear
                in customer photo libraries.
              </p>
            </div>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <input
              type="search"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Search samples"
              className="min-h-9 min-w-0 flex-1 rounded-md border border-line bg-surface-raised px-2 text-xs text-ink-900"
            />
            <AssetUploadButton
              defaultKind="sample_photo"
              fixedKind="sample_photo"
              label="Upload"
              title="Upload template sample photos"
              onCompleted={onUploaded}
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {samples.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-600">
              No sample photos match. Upload licensed samples or adjust the search.
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-2">
              {samples.map((asset) => (
                <li key={asset.id} className="relative">
                  <PhotoPreviewButton
                    item={templateAssetPreviewItem(asset)}
                    type="button"
                    draggable={asset.processingState === "ready"}
                    className="group relative block w-full overflow-hidden rounded-lg border border-line bg-surface-muted text-left shadow-soft transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                    onClick={() => {
                      const input = {
                        widthPx: asset.widthPx,
                        heightPx: asset.heightPx,
                        templateAssetId: asset.id,
                      };
                      if (selectedSlotId) {
                        placeSample(asset.id, input);
                      } else {
                        addPhoto(asset.id, input);
                      }
                    }}
                    onDragStart={(event) => {
                      event.dataTransfer.setData("application/x-luma-photo", asset.id);
                      event.dataTransfer.effectAllowed = "copy";
                    }}
                    title={`${asset.name} · ${asset.licence}`}
                  >
                    <span className="block aspect-square">
                      {asset.thumbUrl || asset.previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={asset.thumbUrl || asset.previewUrl}
                          alt=""
                          className="h-full w-full object-cover"
                          loading="lazy"
                          draggable={false}
                        />
                      ) : (
                        <span className="flex h-full items-center justify-center px-2 text-center text-[10px] text-ink-500">
                          {sampleState(asset.processingState)}
                        </span>
                      )}
                    </span>
                    <span className="block border-t border-line px-2 py-1">
                      <span className="block truncate text-[11px] font-semibold text-ink-900">
                        {asset.name}
                      </span>
                      <span className="block truncate text-[10px] text-ink-500">
                        {asset.licence || "licence missing"}
                      </span>
                    </span>
                  </PhotoPreviewButton>
                  {!asset.publicUse ? (
                    <span className="bg-amber-100 text-amber-900 absolute right-1 top-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase">
                      internal
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[11px] leading-relaxed text-ink-500">
            {selectedSlotId
              ? "A photo slot is selected: clicking a sample places it in that slot."
              : "Drag a sample onto a photo slot, or select a photo slot and click a sample to place it."}{" "}
            Publishing checks that every sample has a licence and public-use clearance.
          </p>
        </div>
      </div>
    </PhotoPreviewProvider>
  );
}
