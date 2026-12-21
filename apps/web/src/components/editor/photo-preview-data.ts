import type { TemplateAsset } from "@/lib/admin-template-api";
import type { ProjectPhoto } from "@/lib/project-client";

import type { PhotoQualityWarning } from "./photo-quality";

/**
 * Normalised view model for both project photos and admin sample assets.
 * Deliberately excludes metadata/EXIF so location data can never reach the card.
 */
export interface PhotoPreviewItem {
  id: string;
  name: string;
  previewUrl: string | null;
  thumbUrl: string | null;
  width: number | null;
  height: number | null;
  capturedAt: string | null;
  usedCount?: number | null;
  blurScore: number | null;
  warnings: PhotoQualityWarning[];
  dpi: Record<string, unknown>;
}

export function projectPhotoPreviewItem(photo: ProjectPhoto, usedCount?: number): PhotoPreviewItem {
  return {
    id: photo.id,
    name: photo.filename,
    previewUrl: photo.previewUrl,
    thumbUrl: photo.thumbUrl,
    width: photo.width,
    height: photo.height,
    capturedAt: photo.capturedAt,
    ...(usedCount === undefined ? {} : { usedCount }),
    blurScore: photo.blurScore,
    warnings: photo.warnings,
    dpi: photo.dpi,
  };
}

export function templateAssetPreviewItem(asset: TemplateAsset): PhotoPreviewItem {
  return {
    id: asset.id,
    name: asset.originalFilename ?? asset.name,
    previewUrl: asset.previewUrl || null,
    thumbUrl: asset.thumbUrl || null,
    width: asset.widthPx,
    height: asset.heightPx,
    capturedAt: null,
    blurScore: null,
    warnings: asset.warnings,
    dpi: asset.dpi,
  };
}
