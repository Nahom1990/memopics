import type { Database } from "@photobook/db";

import { loadAssetsByIds, signAssetVariant } from "./admin-assets";

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

export interface TemplatePreviewPhotoRef {
  photoId: string;
  assetId: string;
}

function nonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Finds the template asset backing each photo id in a published document.
 * Published previews only use the sample assets referenced by that immutable
 * version, never the rest of the admin asset library.
 */
export function templatePreviewPhotoRefs(document: unknown): TemplatePreviewPhotoRef[] {
  const root = asRecord(document);
  if (!root) return [];

  const templateAssetByPhotoId = new Map<string, string>();
  const assets = asRecord(root.assets) ?? {};
  for (const [photoId, rawAsset] of Object.entries(assets)) {
    const asset = asRecord(rawAsset);
    if (!asset) continue;
    const templateAssetId = nonEmptyString(asset.templateAssetId);
    if (!templateAssetId) continue;
    templateAssetByPhotoId.set(photoId, templateAssetId);
    const alias = nonEmptyString(asset.photoId);
    if (alias) templateAssetByPhotoId.set(alias, templateAssetId);
  }

  const refs = new Map<string, string>();
  const spreads = [root.cover, ...(Array.isArray(root.spreads) ? root.spreads : [])];
  for (const rawSpread of spreads) {
    const spread = asRecord(rawSpread);
    if (!spread || !Array.isArray(spread.elements)) continue;
    for (const rawElement of spread.elements) {
      const element = asRecord(rawElement);
      if (!element || element.type !== "photo-frame") continue;
      const slot = asRecord(element.templatePhotoSlot);
      const sampleAssetId = nonEmptyString(slot?.sampleAssetId);
      const samplePhotoId = nonEmptyString(slot?.samplePhotoId);
      const photoId =
        nonEmptyString(element.photoId) || samplePhotoId || sampleAssetId || undefined;
      if (!photoId) continue;
      const assetId = templateAssetByPhotoId.get(photoId) || sampleAssetId || samplePhotoId;
      if (assetId) refs.set(photoId, assetId);
    }
  }

  return [...refs].map(([photoId, assetId]) => ({ photoId, assetId }));
}

export async function resolveTemplatePreviewPhotos(
  db: Database,
  document: unknown,
): Promise<Record<string, string>> {
  const refs = templatePreviewPhotoRefs(document);
  if (refs.length === 0) return {};

  const assets = await loadAssetsByIds(
    db,
    refs.map((ref) => ref.assetId),
  );
  const urls = new Map<string, string>();
  await Promise.all(
    [...new Set(refs.map((ref) => ref.assetId))].map(async (assetId) => {
      const asset = assets.get(assetId);
      if (!asset) return;
      const url = await signAssetVariant(asset, "detail");
      if (url) urls.set(assetId, url);
    }),
  );

  const photos: Record<string, string> = {};
  for (const ref of refs) {
    const url = urls.get(ref.assetId);
    if (url) photos[ref.photoId] = url;
  }
  return photos;
}
