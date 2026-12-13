import {
  defaultProductRules,
  detectAssetFileType,
  dpiForAllSizes,
  normaliseExif,
  sanitiseSvg,
  type AssetKind,
} from "@photobook/projects";
import type { Database } from "@photobook/db";
import {
  templateAssetVersions,
  templateAssets,
  type TemplateAsset,
  type TemplateAssetVersion,
} from "@photobook/db/schema";
import type { ObjectStorage } from "@photobook/storage";
import { and, eq } from "drizzle-orm";
import exifr from "exifr";
import convertHeic from "heic-convert";
import { createHash } from "node:crypto";
import sharp, { type Metadata } from "sharp";

import { workerEnv } from "./env";
import { derivativesBucket, requireWorkerStorage } from "./storage";

export interface AssetWarning {
  code: string;
  message: string;
}

interface StoredDerivative {
  bucket: string;
  key: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface TemplateAssetResult {
  state: "ready" | "failed";
  warnings: AssetWarning[];
  failureReason: string | null;
  width: number | null;
  height: number | null;
  mimeType: string | null;
}

export interface ProcessTemplateAssetDeps {
  db: Database;
  storage?: ObjectStorage;
  derivativeBucket?: string;
  maxPixels?: number;
  maxDimension?: number;
  now?: () => Date;
}

class PermanentAssetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentAssetError";
  }
}

const derivativeSpecs = [
  { variant: "thumb", width: 400, height: 400, fit: "inside" as const, quality: 78 },
  { variant: "card", width: 640, height: 900, fit: "inside" as const, quality: 80 },
  { variant: "detail", width: 1600, height: 1600, fit: "inside" as const, quality: 82 },
  { variant: "edit", width: 3000, height: 3000, fit: "inside" as const, quality: 88 },
  { variant: "social", width: 1200, height: 630, fit: "cover" as const, quality: 82 },
] as const;

function configureSharp(): void {
  sharp.cache({
    memory: Math.min(workerEnv.IMAGE_MEMORY_MB, 1024),
    files: 20,
    items: 100,
  });
  sharp.concurrency(1);
}

function checksum(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function derivativeKey(
  assetId: string,
  version: number,
  variant: string,
  extension = "webp",
): string {
  return `template-assets/${assetId}/v${version}/${variant}.${extension}`;
}

async function markFailed(
  db: Database,
  asset: TemplateAsset,
  version: TemplateAssetVersion,
  reason: string,
  now: () => Date,
): Promise<TemplateAssetResult> {
  await Promise.all([
    db
      .update(templateAssets)
      .set({ processingState: "failed", failureReason: reason, updatedAt: now() })
      .where(eq(templateAssets.id, asset.id)),
    db
      .update(templateAssetVersions)
      .set({
        metadata: { ...version.metadata, failureReason: reason },
      })
      .where(eq(templateAssetVersions.id, version.id)),
  ]);
  return {
    state: "failed",
    warnings: [],
    failureReason: reason,
    width: null,
    height: null,
    mimeType: null,
  };
}

async function storeSvgDerivatives(input: {
  asset: TemplateAsset;
  version: TemplateAssetVersion;
  storage: ObjectStorage;
  bucket: string;
  raw: Uint8Array;
  sanitised: string;
  width: number;
  height: number;
}): Promise<{ key: string; sizeBytes: number; derivatives: Record<string, StoredDerivative> }> {
  const bytes = new TextEncoder().encode(input.sanitised);
  await input.storage.putObject({
    bucket: input.version.bucket,
    key: input.version.objectKey,
    body: bytes,
    mimeType: "image/svg+xml",
    metadata: {
      assetId: input.asset.id,
      version: String(input.version.version),
      sanitised: "true",
    },
  });

  const stored: StoredDerivative = {
    bucket: input.version.bucket,
    key: input.version.objectKey,
    mimeType: "image/svg+xml",
    width: input.width,
    height: input.height,
    sizeBytes: bytes.byteLength,
  };
  const derivatives = Object.fromEntries(
    derivativeSpecs.map((spec) => [spec.variant, stored]),
  ) as Record<string, StoredDerivative>;
  return { key: input.version.objectKey, sizeBytes: bytes.byteLength, derivatives };
}

async function storeRasterDerivatives(input: {
  asset: TemplateAsset;
  version: TemplateAssetVersion;
  storage: ObjectStorage;
  bucket: string;
  source: Buffer;
  maxPixels: number;
}): Promise<Record<string, StoredDerivative>> {
  const derivatives: Record<string, StoredDerivative> = {};
  for (const spec of derivativeSpecs) {
    const result = await sharp(input.source, {
      limitInputPixels: input.maxPixels,
      failOn: "error",
    })
      .rotate()
      .toColourspace("srgb")
      .resize(spec.width, spec.height, {
        fit: spec.fit,
        withoutEnlargement: spec.fit === "inside",
        position: "centre",
      })
      .webp({ quality: spec.quality, effort: 4 })
      .toBuffer({ resolveWithObject: true });

    const key = derivativeKey(input.asset.id, input.version.version, spec.variant);
    await input.storage.putObject({
      bucket: input.bucket,
      key,
      body: result.data,
      mimeType: "image/webp",
      metadata: {
        assetId: input.asset.id,
        version: String(input.version.version),
        variant: spec.variant,
      },
    });
    derivatives[spec.variant] = {
      bucket: input.bucket,
      key,
      mimeType: "image/webp",
      width: result.info.width,
      height: result.info.height,
      sizeBytes: result.info.size,
    };
  }
  return derivatives;
}

export async function processTemplateAsset(
  input: { assetId: string; version: number },
  deps: ProcessTemplateAssetDeps,
): Promise<TemplateAssetResult> {
  configureSharp();
  const storage = deps.storage ?? requireWorkerStorage();
  const bucket = deps.derivativeBucket ?? derivativesBucket();
  const now = deps.now ?? (() => new Date());
  const maxPixels = deps.maxPixels ?? workerEnv.IMAGE_MAX_PIXELS;
  const maxDimension = deps.maxDimension ?? workerEnv.IMAGE_MAX_DIMENSION;

  const [row] = await deps.db
    .select({ asset: templateAssets, version: templateAssetVersions })
    .from(templateAssetVersions)
    .innerJoin(templateAssets, eq(templateAssetVersions.assetId, templateAssets.id))
    .where(
      and(eq(templateAssets.id, input.assetId), eq(templateAssetVersions.version, input.version)),
    )
    .limit(1);
  if (!row) throw new PermanentAssetError("This asset no longer exists.");
  const { asset, version } = row;

  if (
    (asset.processingState === "ready" || asset.processingState === "failed") &&
    asset.currentVersion === version.version
  ) {
    return {
      state: asset.processingState,
      warnings: asset.warnings as AssetWarning[],
      failureReason: asset.failureReason,
      width: asset.widthPx,
      height: asset.heightPx,
      mimeType: asset.detectedMimeType,
    };
  }

  await deps.db
    .update(templateAssets)
    .set({ processingState: "processing", failureReason: null, updatedAt: now() })
    .where(eq(templateAssets.id, asset.id));

  try {
    const raw = await storage.getObject({ bucket: version.bucket, key: version.objectKey });
    const detected = detectAssetFileType(raw);
    if (!detected) {
      throw new PermanentAssetError(
        "This file is not a JPEG, PNG, WebP, HEIC or SVG image, even if its name says so.",
      );
    }
    const declared = version.mimeType.toLowerCase();
    const heicPair =
      (declared === "image/heic" || declared === "image/heif") && detected.type === "heic";
    if (declared !== detected.mimeType && !heicPair) {
      throw new PermanentAssetError(
        "The file type does not match the file contents. Re-export it and try again.",
      );
    }

    let mimeType = detected.mimeType;
    let width = 0;
    let height = 0;
    let sizeBytes = raw.byteLength;
    let checksumSha256 = checksum(raw);
    let sanitised = false;
    let derivatives: Record<string, StoredDerivative> = {};
    const sanitisedRemoved: string[] = [];
    const metadata: Record<string, unknown> = {};

    if (detected.type === "svg") {
      const text = new TextDecoder("utf-8", { fatal: false }).decode(raw);
      let result: ReturnType<typeof sanitiseSvg>;
      try {
        result = sanitiseSvg(text);
      } catch (error) {
        throw new PermanentAssetError(
          error instanceof Error ? error.message : "This SVG could not be sanitised.",
        );
      }
      width = result.width ?? 0;
      height = result.height ?? 0;
      const stored = await storeSvgDerivatives({
        asset,
        version,
        storage,
        bucket,
        raw,
        sanitised: result.svg,
        width,
        height,
      });
      derivatives = stored.derivatives;
      sizeBytes = stored.sizeBytes;
      checksumSha256 = checksum(new TextEncoder().encode(result.svg));
      sanitised = true;
      sanitisedRemoved.push(...result.removed);
      metadata.sanitisedRemoved = [...new Set(result.removed)];
      metadata.sourceFormat = "svg";
    } else {
      let source: Buffer = Buffer.from(raw);
      if (detected.type === "heic") {
        try {
          source = await convertHeic({ buffer: source, format: "JPEG", quality: 0.92 });
        } catch {
          throw new PermanentAssetError(
            "This HEIC file could not be read. Export it as JPEG and try again.",
          );
        }
      }

      let sharpMetadata: Metadata;
      try {
        sharpMetadata = await sharp(source, {
          limitInputPixels: maxPixels,
          failOn: "error",
        }).metadata();
      } catch (error) {
        if (String(error).toLowerCase().includes("pixel limit")) {
          throw new PermanentAssetError(
            "This image is too large to process safely. Choose a smaller export.",
          );
        }
        throw new PermanentAssetError("This image could not be read. It may be corrupt.");
      }

      width = sharpMetadata.autoOrient?.width ?? sharpMetadata.width ?? 0;
      height = sharpMetadata.autoOrient?.height ?? sharpMetadata.height ?? 0;
      if (width <= 0 || height <= 0) {
        throw new PermanentAssetError("This image has no readable dimensions.");
      }
      if (width > maxDimension || height > maxDimension || width * height > maxPixels) {
        throw new PermanentAssetError(
          "This image is too large to process safely. Choose a smaller export.",
        );
      }

      const rawExif = (await exifr
        .parse(source, { gps: true, tiff: true, exif: true, ifd0: {} })
        .catch(() => null)) as Record<string, unknown> | null;
      const exif = normaliseExif(rawExif);
      metadata.exif = exif;
      metadata.hasAlpha = Boolean(sharpMetadata.hasAlpha);
      if (detected.type === "heic") {
        mimeType = "image/jpeg";
      }

      derivatives = await storeRasterDerivatives({
        asset,
        version,
        storage,
        bucket,
        source,
        maxPixels,
      });
    }

    const dpi = dpiForAllSizes(width, height, defaultProductRules);
    const warnings: AssetWarning[] = [];
    const lowSizes = Object.entries(dpi)
      .filter(([, result]) => result.status === "low")
      .map(([key]) => defaultProductRules.sizes.find((size) => size.key === key)?.label ?? key);
    if (lowSizes.length > 0) {
      warnings.push({
        code: "low_dpi",
        message: `This image is below ${defaultProductRules.dpi.caution} DPI for ${lowSizes.join(", ")}. It may look soft in print.`,
      });
    } else {
      const cautionSizes = Object.entries(dpi)
        .filter(([, result]) => result.status === "caution")
        .map(([key]) => defaultProductRules.sizes.find((size) => size.key === key)?.label ?? key);
      if (cautionSizes.length > 0) {
        warnings.push({
          code: "low_dpi_caution",
          message: `This image is below ${defaultProductRules.dpi.good} DPI for ${cautionSizes.join(", ")}. Preview it before publishing.`,
        });
      }
    }
    if (Math.min(width, height) < 800) {
      warnings.push({
        code: "too_small",
        message: "This image is quite small and may look soft at full-page sizes.",
      });
    }

    const assetKind = asset.kind as AssetKind;
    if (assetKind === "cover_image" && (width < 1200 || height < 630)) {
      warnings.push({
        code: "small_cover",
        message: "Cover images should be at least 1200 × 630 px for storefront and social cards.",
      });
    }

    await deps.db.transaction(async (tx) => {
      await tx
        .update(templateAssetVersions)
        .set({
          mimeType,
          sizeBytes,
          widthPx: width,
          heightPx: height,
          checksumSha256,
          derivatives,
          warnings,
          dpi,
          metadata: { ...version.metadata, ...metadata },
        })
        .where(eq(templateAssetVersions.id, version.id));

      await tx
        .update(templateAssets)
        .set({
          url: "",
          mimeType,
          detectedMimeType: mimeType,
          storageBucket: version.bucket,
          storageKey: version.objectKey,
          sizeBytes,
          widthPx: width,
          heightPx: height,
          checksumSha256,
          currentVersion: version.version,
          processingState: "ready",
          failureReason: null,
          sanitised,
          dpi,
          warnings,
          derivatives,
          metadata: {
            ...asset.metadata,
            ...metadata,
            ...(sanitisedRemoved.length > 0
              ? { sanitisedRemoved: [...new Set(sanitisedRemoved)] }
              : {}),
          },
          updatedAt: now(),
        })
        .where(eq(templateAssets.id, asset.id));
    });

    return {
      state: "ready",
      warnings,
      failureReason: null,
      width,
      height,
      mimeType,
    };
  } catch (error) {
    if (error instanceof PermanentAssetError) {
      return markFailed(deps.db, asset, version, error.message, now);
    }
    throw error;
  }
}

export async function processTemplateAssetWithTimeout(
  input: { assetId: string; version: number },
  deps: ProcessTemplateAssetDeps,
): Promise<TemplateAssetResult> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      processTemplateAsset(input, deps),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new PermanentAssetError("Image processing took too long.")),
          workerEnv.IMAGE_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (error) {
    if (error instanceof PermanentAssetError) {
      const [row] = await deps.db
        .select({ asset: templateAssets, version: templateAssetVersions })
        .from(templateAssetVersions)
        .innerJoin(templateAssets, eq(templateAssetVersions.assetId, templateAssets.id))
        .where(
          and(
            eq(templateAssets.id, input.assetId),
            eq(templateAssetVersions.version, input.version),
          ),
        )
        .limit(1);
      if (row) return markFailed(deps.db, row.asset, row.version, error.message, () => new Date());
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
