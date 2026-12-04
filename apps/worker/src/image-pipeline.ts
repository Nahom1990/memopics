import {
  defaultProductRules,
  detectImageType,
  dpiForAllSizes,
  normaliseExif,
  type ProductConfig,
  type ProductRules,
} from "@photobook/projects";
import type { Database } from "@photobook/db";
import { photoDerivatives, photos, projectProductConfigs, type Photo } from "@photobook/db/schema";
import type { ObjectStorage } from "@photobook/storage";
import { derivativeKey } from "@photobook/storage";
import { and, eq, inArray, isNotNull, ne } from "drizzle-orm";
import exifr from "exifr";
import convertHeic from "heic-convert";
import sharp, { type Metadata } from "sharp";

import { workerEnv } from "./env";
import { derivativesBucket, requireWorkerStorage } from "./storage";

const MIN_USABLE_EDGE = 800;
const BLUR_WARNING_THRESHOLD = 40;

export class PermanentPhotoError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PermanentPhotoError";
    this.code = code;
  }
}

export interface PhotoWarning {
  code: string;
  message: string;
}

export interface PipelineResult {
  state: "ready" | "warning" | "failed";
  warnings: PhotoWarning[];
  failureReason: string | null;
  width: number | null;
  height: number | null;
  perceptualHash: string | null;
  blurScore: number | null;
  dpi: Record<string, { dpi: number; status: string }>;
}

export interface ProcessPhotoDeps {
  db: Database;
  storage?: ObjectStorage;
  rules?: ProductRules;
  now?: () => Date;
  limits?: { maxPixels: number; maxDimension: number };
  derivativesBucketName?: string;
}

function configuredSharp(): void {
  sharp.cache({
    memory: Math.min(workerEnv.IMAGE_MEMORY_MB, 1024),
    files: 20,
    items: 100,
  });
  sharp.concurrency(1);
}

function clampToByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function toHex(value: number): string {
  return value.toString(16).padStart(2, "0");
}

function decodeHex(value: string): bigint | null {
  try {
    return BigInt(`0x${value}`);
  } catch {
    return null;
  }
}

export function hammingDistance(left: string, right: string): number {
  const a = decodeHex(left);
  const b = decodeHex(right);
  if (a === null || b === null) return Number.MAX_SAFE_INTEGER;
  let xor = a ^ b;
  let distance = 0;
  while (xor > 0n) {
    distance += Number(xor & 1n);
    xor >>= 1n;
  }
  return distance;
}

export async function differenceHash(buffer: Buffer, limitPixels: number): Promise<string> {
  const { data, info } = await sharp(buffer, {
    limitInputPixels: limitPixels,
    failOn: "error",
  })
    .rotate()
    .resize(9, 8, { fit: "fill" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = 0n;
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const left = data[y * info.width + x] ?? 0;
      const right = data[y * info.width + x + 1] ?? 0;
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, "0");
}

export async function laplacianVariance(buffer: Buffer, limitPixels: number): Promise<number> {
  const { data, info } = await sharp(buffer, {
    limitInputPixels: limitPixels,
    failOn: "error",
  })
    .rotate()
    .resize(512, 512, { fit: "inside", withoutEnlargement: true })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const width = info.width;
  const height = info.height;
  const responses: number[] = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const center = data[y * width + x] ?? 0;
      const up = data[(y - 1) * width + x] ?? 0;
      const down = data[(y + 1) * width + x] ?? 0;
      const left = data[y * width + x - 1] ?? 0;
      const right = data[y * width + x + 1] ?? 0;
      responses.push(up + down + left + right - 4 * center);
    }
  }
  if (responses.length === 0) return 0;
  const mean = responses.reduce((sum, value) => sum + value, 0) / responses.length;
  const variance =
    responses.reduce((sum, value) => sum + (value - mean) ** 2, 0) / responses.length;
  return Math.round(variance * 100) / 100;
}

export async function exposureStats(
  buffer: Buffer,
  limitPixels: number,
): Promise<{ mean: number; stddev: number; shadows: number; highlights: number }> {
  const { data } = await sharp(buffer, {
    limitInputPixels: limitPixels,
    failOn: "error",
  })
    .rotate()
    .resize(128, 128, { fit: "inside", withoutEnlargement: true })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let sum = 0;
  let sumSquares = 0;
  let shadows = 0;
  let highlights = 0;
  for (const value of data) {
    sum += value;
    sumSquares += value * value;
    if (value < 16) shadows += 1;
    if (value > 239) highlights += 1;
  }
  const total = data.length || 1;
  const mean = sum / total;
  return {
    mean: Math.round(mean * 100) / 100,
    stddev: Math.round(Math.sqrt(Math.max(0, sumSquares / total - mean * mean)) * 100) / 100,
    shadows: Math.round((shadows / total) * 10_000) / 100,
    highlights: Math.round((highlights / total) * 10_000) / 100,
  };
}

export async function dominantColors(
  buffer: Buffer,
  limitPixels: number,
  count = 5,
): Promise<string[]> {
  const { data } = await sharp(buffer, {
    limitInputPixels: limitPixels,
    failOn: "error",
  })
    .rotate()
    .resize(32, 32, { fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const buckets = new Map<string, { count: number; r: number; g: number; b: number }>();
  for (let index = 0; index + 2 < data.length; index += 3) {
    const r = data[index] ?? 0;
    const g = data[index + 1] ?? 0;
    const b = data[index + 2] ?? 0;
    const key = `${r >> 5}-${g >> 5}-${b >> 5}`;
    const entry = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    entry.count += 1;
    entry.r += r;
    entry.g += g;
    entry.b += b;
    buckets.set(key, entry);
  }

  return [...buckets.values()]
    .sort((left, right) => right.count - left.count)
    .slice(0, count)
    .map(
      (entry) =>
        `#${toHex(clampToByte(entry.r / entry.count))}${toHex(clampToByte(entry.g / entry.count))}${toHex(clampToByte(entry.b / entry.count))}`,
    );
}

async function readProjectConfig(db: Database, projectId: string): Promise<ProductConfig> {
  const [row] = await db
    .select()
    .from(projectProductConfigs)
    .where(eq(projectProductConfigs.projectId, projectId))
    .limit(1);
  if (!row) {
    return {
      size: "20x20",
      binding: "hardcover",
      cover: "photo-wrap",
      pageCount: 24,
    };
  }
  return {
    size: row.sizeKey as ProductConfig["size"],
    binding: row.bindingKey as ProductConfig["binding"],
    cover: row.coverKey as ProductConfig["cover"],
    pageCount: row.pageCount,
  };
}

interface DerivativeSpec {
  kind: "thumb" | "preview" | "edit";
  px: number;
  quality: number;
}

const derivativeSpecs: DerivativeSpec[] = [
  { kind: "thumb", px: 320, quality: 78 },
  { kind: "preview", px: 1600, quality: 82 },
  { kind: "edit", px: 3000, quality: 88 },
];

async function generateDerivatives(
  buffer: Buffer,
  deps: ProcessPhotoDeps,
  photo: Photo,
  limitPixels: number,
): Promise<void> {
  const storage = deps.storage ?? requireWorkerStorage();
  const bucket = deps.derivativesBucketName ?? derivativesBucket();
  for (const spec of derivativeSpecs) {
    const result = await sharp(buffer, {
      limitInputPixels: limitPixels,
      failOn: "error",
    })
      .rotate()
      .toColourspace("srgb")
      .resize(spec.px, spec.px, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: spec.quality, effort: 4 })
      .toBuffer({ resolveWithObject: true });

    const key = derivativeKey(photo.projectId, photo.id, spec.kind);
    await storage.putObject({
      bucket,
      key,
      body: result.data,
      mimeType: "image/webp",
      metadata: { photoId: photo.id, kind: spec.kind },
    });
    await deps.db
      .insert(photoDerivatives)
      .values({
        photoId: photo.id,
        kind: spec.kind,
        bucket,
        objectKey: key,
        mimeType: "image/webp",
        width: result.info.width,
        height: result.info.height,
        sizeBytes: result.info.size,
      })
      .onConflictDoUpdate({
        target: [photoDerivatives.photoId, photoDerivatives.kind],
        set: {
          bucket,
          objectKey: key,
          mimeType: "image/webp",
          width: result.info.width,
          height: result.info.height,
          sizeBytes: result.info.size,
        },
      });
  }
}

async function nearDuplicateWarning(
  db: Database,
  photoId: string,
  projectId: string,
  hash: string,
  threshold: number,
): Promise<PhotoWarning | null> {
  const rows = await db
    .select({ id: photos.id, hash: photos.perceptualHash })
    .from(photos)
    .where(
      and(
        eq(photos.projectId, projectId),
        ne(photos.id, photoId),
        isNotNull(photos.perceptualHash),
        inArray(photos.state, ["ready", "warning"]),
      ),
    );
  for (const row of rows) {
    if (row.hash && hammingDistance(hash, row.hash) <= threshold) {
      return {
        code: "near_duplicate",
        message: "This looks very similar to another photo in this book.",
      };
    }
  }
  return null;
}

export async function processPhoto(
  input: { photoId: string; projectId: string },
  deps: ProcessPhotoDeps,
): Promise<PipelineResult> {
  configuredSharp();
  const rules = deps.rules ?? defaultProductRules;
  const storage = deps.storage ?? requireWorkerStorage();
  const now = deps.now ?? (() => new Date());
  const limits = deps.limits ?? {
    maxPixels: workerEnv.IMAGE_MAX_PIXELS,
    maxDimension: workerEnv.IMAGE_MAX_DIMENSION,
  };

  const [photo] = await deps.db
    .select()
    .from(photos)
    .where(and(eq(photos.id, input.photoId), eq(photos.projectId, input.projectId)))
    .limit(1);
  if (!photo) throw new PermanentPhotoError("missing_photo", "This photo no longer exists.");

  if (photo.state === "ready" || photo.state === "warning") {
    return {
      state: photo.state,
      warnings: photo.warnings,
      failureReason: null,
      width: photo.width,
      height: photo.height,
      perceptualHash: photo.perceptualHash,
      blurScore: photo.blurScore,
      dpi: photo.dpi as Record<string, { dpi: number; status: string }>,
    };
  }

  await deps.db
    .update(photos)
    .set({ state: "processing", processingStartedAt: now(), updatedAt: now() })
    .where(eq(photos.id, photo.id));

  try {
    const original = await storage.getObject({
      bucket: photo.originalBucket,
      key: photo.originalKey,
    });
    const buffer = Buffer.from(original);
    const detected = detectImageType(buffer);
    if (!detected) {
      throw new PermanentPhotoError(
        "unsupported_type",
        "This file is not a JPEG, PNG, HEIC or WebP image, even if its name says so.",
      );
    }
    if (photo.declaredMimeType !== detected.mimeType && detected.type !== "heic") {
      throw new PermanentPhotoError(
        "type_mismatch",
        "The file type does not match the file contents. Re-export it and try again.",
      );
    }

    // Sharp's prebuilt libvips can ship without the HEVC decoder. The
    // libheif WASM fallback turns HEIC/HEIF into a JPEG working copy first.
    let source: Buffer<ArrayBufferLike> = buffer;
    if (detected.type === "heic") {
      try {
        source = await convertHeic({ buffer, format: "JPEG", quality: 0.92 });
      } catch {
        throw new PermanentPhotoError(
          "corrupt",
          "This HEIC photo could not be read. Export it as JPEG and try again.",
        );
      }
    }

    let metadata: Metadata;
    try {
      metadata = await sharp(source, {
        limitInputPixels: limits.maxPixels,
        failOn: "error",
      }).metadata();
    } catch (error) {
      if (String(error).toLowerCase().includes("pixel limit")) {
        throw new PermanentPhotoError(
          "too_large",
          "This photo is too large to process safely. Choose a smaller export.",
        );
      }
      throw new PermanentPhotoError(
        "corrupt",
        "This photo could not be read. It may be truncated or corrupt.",
      );
    }

    const width = metadata.autoOrient?.width ?? metadata.width ?? 0;
    const height = metadata.autoOrient?.height ?? metadata.height ?? 0;
    if (width <= 0 || height <= 0) {
      throw new PermanentPhotoError("corrupt", "This photo has no readable dimensions.");
    }
    if (
      width > limits.maxDimension ||
      height > limits.maxDimension ||
      width * height > limits.maxPixels
    ) {
      throw new PermanentPhotoError(
        "too_large",
        "This photo is too large to process safely. Choose a smaller export.",
      );
    }

    const rawExif = (await exifr
      .parse(buffer, { gps: true, tiff: true, exif: true, ifd0: {} })
      .catch(() => null)) as Record<string, unknown> | null;
    const exif = normaliseExif(rawExif);

    await generateDerivatives(source, deps, photo, limits.maxPixels);

    const [hash, blurScore, exposure, colors] = await Promise.all([
      differenceHash(source, limits.maxPixels),
      laplacianVariance(source, limits.maxPixels),
      exposureStats(source, limits.maxPixels),
      dominantColors(source, limits.maxPixels),
    ]);

    const config = await readProjectConfig(deps.db, photo.projectId);
    const dpi = dpiForAllSizes(width, height, rules);
    const chosenDpi = dpi[config.size];
    const sizeLabel = rules.sizes.find((entry) => entry.key === config.size)?.label ?? config.size;
    const warnings: PhotoWarning[] = [];

    if (chosenDpi?.status === "low") {
      warnings.push({
        code: "low_resolution",
        message: `This photo is ${chosenDpi.dpi} DPI at ${sizeLabel}. We recommend at least ${rules.dpi.good} DPI.`,
      });
    } else if (chosenDpi?.status === "caution") {
      warnings.push({
        code: "low_resolution_caution",
        message: `This photo is ${chosenDpi.dpi} DPI at ${sizeLabel}. It may look slightly soft in print.`,
      });
    }
    if (Math.min(width, height) < MIN_USABLE_EDGE) {
      warnings.push({
        code: "too_small",
        message: "This photo is quite small. It may look soft on a full page.",
      });
    }
    if (blurScore < BLUR_WARNING_THRESHOLD) {
      warnings.push({
        code: "blurry",
        message: "This photo looks soft or blurry. Consider a sharper shot.",
      });
    }
    if (exposure.shadows > 35 || exposure.highlights > 35) {
      warnings.push({
        code: "exposure",
        message: "This photo is strongly under- or over-exposed.",
      });
    }
    const duplicate = await nearDuplicateWarning(
      deps.db,
      photo.id,
      photo.projectId,
      hash,
      rules.nearDuplicateHammingDistance,
    );
    if (duplicate) warnings.push(duplicate);

    const state = warnings.length > 0 ? "warning" : "ready";
    await deps.db
      .update(photos)
      .set({
        state,
        detectedMimeType: detected.mimeType,
        width,
        height,
        capturedAt: exif.capturedAt ? new Date(exif.capturedAt) : null,
        cameraMake: exif.cameraMake,
        cameraModel: exif.cameraModel,
        lens: exif.lens,
        exif: exif as unknown as Record<string, unknown>,
        perceptualHash: hash,
        blurScore,
        exposure,
        dominantColors: colors,
        dpi,
        warnings,
        failureReason: null,
        faceBoxes: null,
        processedAt: now(),
        updatedAt: now(),
      })
      .where(eq(photos.id, photo.id));

    return {
      state,
      warnings,
      failureReason: null,
      width,
      height,
      perceptualHash: hash,
      blurScore,
      dpi,
    };
  } catch (error) {
    if (error instanceof PermanentPhotoError) {
      await deps.db
        .update(photos)
        .set({
          state: "failed",
          failureReason: error.message,
          processedAt: now(),
          updatedAt: now(),
        })
        .where(eq(photos.id, photo.id));
      return {
        state: "failed",
        warnings: [],
        failureReason: error.message,
        width: null,
        height: null,
        perceptualHash: null,
        blurScore: null,
        dpi: {},
      };
    }
    throw error;
  }
}

export async function processPhotoWithTimeout(
  input: { photoId: string; projectId: string },
  deps: ProcessPhotoDeps,
): Promise<PipelineResult> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      processPhoto(input, deps),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new PermanentPhotoError("timeout", "Image processing took too long.")),
          workerEnv.IMAGE_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (error) {
    if (error instanceof PermanentPhotoError && error.code === "timeout") {
      await deps.db
        .update(photos)
        .set({
          state: "failed",
          failureReason: error.message,
          processedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(photos.id, input.photoId));
      return {
        state: "failed",
        warnings: [],
        failureReason: error.message,
        width: null,
        height: null,
        perceptualHash: null,
        blurScore: null,
        dpi: {},
      };
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
