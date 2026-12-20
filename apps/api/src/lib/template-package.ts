import type { Database } from "@photobook/db";
import {
  basePageFingerprints,
  documentSchema,
  ensureTemplateOriginIds,
  templateVariantsSchema,
  validateTemplateSizeVariant,
  type PhotoBookDocument,
  type TemplateSizeVariant,
} from "@photobook/document";
import {
  catalogGroups,
  series,
  templateAssets,
  templateAssetVersions,
  templateGroups,
  templateVersions,
  templates,
} from "@photobook/db/schema";
import type { ObjectStorage } from "@photobook/storage";
import { and, eq, inArray } from "drizzle-orm";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { createHash } from "node:crypto";
import { z } from "zod";

import { writeAudit } from "./admin-security";

export const PACKAGE_FORMAT = "luma-template-package";
export const PACKAGE_FORMAT_VERSION = 1;

const assetManifestSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(["sticker", "background", "sample_photo", "logo", "font", "cover_image"]),
  licence: z.string().min(1),
  licenceUrl: z.string().url().nullable(),
  attribution: z.string().nullable(),
  source: z.string().nullable(),
  tags: z.array(z.string()),
  publicUse: z.boolean(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  widthPx: z.number().int().positive().nullable(),
  heightPx: z.number().int().positive().nullable(),
  checksumSha256: z.string().nullable(),
  originalFilename: z.string().nullable(),
  file: z.string().nullable(),
});

const fileSchema = z.object({
  path: z.string(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().nonnegative(),
});

const manifestSchema = z.object({
  format: z.literal(PACKAGE_FORMAT),
  formatVersion: z.literal(PACKAGE_FORMAT_VERSION),
  createdAt: z.string(),
  templates: z.array(
    z.object({
      id: z.uuid(),
      slug: z.string(),
      name: z.string(),
      file: z.string(),
    }),
  ),
  assets: z.array(assetManifestSchema),
  files: z.array(fileSchema),
});

const galleryAssetSchema = z.object({
  assetId: z.uuid(),
  alt: z.string().min(1),
  focusX: z.number().int().min(0).max(100),
  focusY: z.number().int().min(0).max(100),
});

const templateFileSchema = z.object({
  template: z.object({
    key: z.string().min(1),
    slug: z.string().min(1),
    name: z.string().min(1),
    description: z.string().nullable(),
    priceFromMinor: z.number().int().nonnegative(),
    currency: z.string().length(3),
    isCustom: z.boolean(),
    sortOrder: z.number().int(),
    featured: z.boolean(),
    tags: z.array(z.string()),
    gallery: z.array(z.string()),
    availableSizes: z.array(z.string()),
    availableBindings: z.array(z.string()),
    offerAutoAdaptedSizes: z.boolean().default(false),
    minPages: z.number().int().min(4),
    maxPages: z.number().int().min(4),
    translationKey: z.string().nullable(),
    assetIds: z.array(z.uuid()),
    coverAssetId: z.uuid().nullable(),
    coverAlt: z.string().nullable(),
    coverFocusX: z.number().int(),
    coverFocusY: z.number().int(),
    galleryAssets: z.array(galleryAssetSchema),
    metadata: z.record(z.string(), z.unknown()),
    seriesKey: z.string(),
    groupKeys: z.array(z.string()),
    theme: z.record(z.string(), z.unknown()).nullable(),
  }),
  document: z.record(z.string(), z.unknown()),
  baseSizeId: z.string().min(1).max(64).optional(),
  variants: z.record(z.string(), z.unknown()).optional(),
});

export interface PackageManifest {
  format: typeof PACKAGE_FORMAT;
  formatVersion: typeof PACKAGE_FORMAT_VERSION;
  createdAt: string;
  templates: Array<{ id: string; slug: string; name: string; file: string }>;
  assets: Array<z.infer<typeof assetManifestSchema>>;
  files: Array<z.infer<typeof fileSchema>>;
}

export interface ExportTemplatePackageInput {
  templateIds?: string[];
  publishedOnly?: boolean;
  sourceEnvironment?: string;
  now?: Date;
}

export interface ExportTemplatePackageResult {
  filename: string;
  bytes: Uint8Array;
  manifest: PackageManifest;
}

export interface ImportTemplatePackageInput {
  bytes: Uint8Array;
  conflictPolicy?: "rename" | "skip" | "fail";
  dryRun?: boolean;
  actorUserId?: string | null;
  requestId?: string;
  enqueueAsset?: (input: { assetId: string; version: number }) => Promise<unknown>;
}

export interface ImportPreviewTemplate {
  sourceId: string;
  slug: string;
  name: string;
  action: "create" | "rename" | "skip";
  nextSlug: string;
  assetCount: number;
}

export interface ImportTemplatePackageResult {
  dryRun: boolean;
  templates: ImportPreviewTemplate[];
  assets: { created: number; reused: number; missingFiles: number };
  warnings: string[];
  createdTemplateIds: string[];
}

export class PackageValidationError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(issues.join(" "));
    this.name = "PackageValidationError";
    this.issues = issues;
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function galleryItems(value: unknown): Array<z.infer<typeof galleryAssetSchema>> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    if (
      typeof item.assetId !== "string" ||
      typeof item.alt !== "string" ||
      typeof item.focusX !== "number" ||
      typeof item.focusY !== "number"
    ) {
      return [];
    }
    return [{ assetId: item.assetId, alt: item.alt, focusX: item.focusX, focusY: item.focusY }];
  });
}

function referencedAssets(template: typeof templates.$inferSelect, document: unknown): string[] {
  const refs = new Set<string>([
    ...stringArray(template.assetIds),
    ...(template.coverAssetId ? [template.coverAssetId] : []),
    ...galleryItems(template.galleryAssets).map((item) => item.assetId),
  ]);
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry);
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    for (const [key, entry] of Object.entries(record)) {
      if ((key === "templateAssetId" || key === "sampleAssetId") && typeof entry === "string") {
        refs.add(entry);
      } else {
        visit(entry);
      }
    }
  };
  visit(document);
  return [...refs];
}

function safeFilename(value: string | null, fallback: string): string {
  const candidate = (value ?? fallback).replace(/[^a-zA-Z0-9._-]+/g, "-");
  return candidate.length > 0 ? candidate : fallback;
}

export async function exportTemplatePackage(
  db: Database,
  storage: ObjectStorage,
  input: ExportTemplatePackageInput = {},
): Promise<ExportTemplatePackageResult> {
  const conditions = [];
  if (input.templateIds && input.templateIds.length > 0) {
    conditions.push(inArray(templates.id, input.templateIds));
  }
  if (input.publishedOnly) conditions.push(eq(templates.status, "published"));
  const rows = await db
    .select()
    .from(templates)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(templates.sortOrder, templates.id);
  if (rows.length === 0) throw new PackageValidationError(["No templates match the export."]);

  const [seriesRows, groupRows] = await Promise.all([
    db.select().from(series),
    db.select().from(catalogGroups),
  ]);
  const seriesById = new Map(seriesRows.map((row) => [row.id, row]));
  const groupById = new Map(groupRows.map((row) => [row.id, row]));
  const versionRows = await db
    .select()
    .from(templateVersions)
    .where(
      inArray(
        templateVersions.templateId,
        rows.map((row) => row.id),
      ),
    );
  const groupLinks = await db
    .select()
    .from(templateGroups)
    .where(
      inArray(
        templateGroups.templateId,
        rows.map((row) => row.id),
      ),
    );
  const documentByTemplate = new Map<string, unknown>();
  const variantsByTemplate = new Map<string, Record<string, unknown>>();
  const baseSizeByTemplate = new Map<string, string>();
  for (const row of rows) {
    const versions = versionRows
      .filter((version) => version.templateId === row.id)
      .sort((left, right) => left.version - right.version);
    const documentVersion =
      versions.find((version) => version.status === "draft") ??
      versions.find((version) => version.status === "published") ??
      versions.at(-1);
    documentByTemplate.set(row.id, documentVersion?.document ?? {});
    variantsByTemplate.set(
      row.id,
      (documentVersion?.variants as Record<string, unknown> | undefined) ?? {},
    );
    const product = (documentVersion?.document as { product?: { size?: string } } | undefined)
      ?.product;
    baseSizeByTemplate.set(row.id, documentVersion?.baseSizeId ?? product?.size ?? "20x20");
  }

  const allAssetIds = new Set<string>();
  for (const row of rows) {
    for (const documentEntry of [documentByTemplate.get(row.id), variantsByTemplate.get(row.id)]) {
      for (const assetId of referencedAssets(row, documentEntry)) {
        allAssetIds.add(assetId);
      }
    }
  }
  const assetRows =
    allAssetIds.size > 0
      ? await db
          .select()
          .from(templateAssets)
          .where(inArray(templateAssets.id, [...allAssetIds]))
      : [];

  const manifest: PackageManifest = {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    createdAt: (input.now ?? new Date()).toISOString(),
    templates: [],
    assets: [],
    files: [],
  };
  const files: Record<string, Uint8Array> = {};

  for (const asset of assetRows) {
    let file: string | null = null;
    if (asset.storageBucket && asset.storageKey) {
      const bytes = await storage.getObject({
        bucket: asset.storageBucket,
        key: asset.storageKey,
      });
      const checksum = sha256(bytes);
      if (asset.checksumSha256 && asset.checksumSha256 !== checksum) {
        throw new PackageValidationError([
          `Asset ${asset.name} failed its stored checksum and cannot be exported.`,
        ]);
      }
      file = `assets/${asset.id}/${safeFilename(asset.originalFilename, "original.bin")}`;
      files[file] = bytes;
      manifest.files.push({ path: file, sha256: checksum, sizeBytes: bytes.byteLength });
    }
    manifest.assets.push({
      id: asset.id,
      name: asset.name,
      kind: asset.kind,
      licence: asset.licence,
      licenceUrl: asset.licenceUrl,
      attribution: asset.attribution,
      source: asset.source,
      tags: stringArray(asset.tags),
      publicUse: asset.publicUse,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      widthPx: asset.widthPx,
      heightPx: asset.heightPx,
      checksumSha256: asset.checksumSha256,
      originalFilename: asset.originalFilename,
      file,
    });
  }

  for (const template of rows) {
    const document = documentByTemplate.get(template.id) as Record<string, unknown> | undefined;
    if (!document) continue;
    const seriesRow = seriesById.get(template.seriesId);
    const groupKeys = groupLinks
      .filter((link) => link.templateId === template.id)
      .map((link) => groupById.get(link.groupId)?.key)
      .filter((key): key is string => Boolean(key));
    const file = `templates/${template.slug}.json`;
    const payload = {
      template: {
        key: template.key,
        slug: template.slug,
        name: template.name,
        description: template.description,
        priceFromMinor: template.priceFromMinor,
        currency: template.currency.trim(),
        isCustom: template.isCustom,
        sortOrder: template.sortOrder,
        featured: template.featured,
        tags: stringArray(template.tags),
        gallery: stringArray(template.gallery),
        availableSizes: stringArray(template.availableSizes),
        availableBindings: stringArray(template.availableBindings),
        offerAutoAdaptedSizes: template.offerAutoAdaptedSizes,
        minPages: template.minPages,
        maxPages: template.maxPages,
        translationKey: template.translationKey,
        assetIds: stringArray(template.assetIds),
        coverAssetId: template.coverAssetId,
        coverAlt: template.coverAlt,
        coverFocusX: template.coverFocusX,
        coverFocusY: template.coverFocusY,
        galleryAssets: galleryItems(template.galleryAssets),
        metadata: template.metadata,
        seriesKey: seriesRow?.key ?? "classic",
        groupKeys,
        theme:
          document.theme && typeof document.theme === "object"
            ? (document.theme as Record<string, unknown>)
            : null,
      },
      document,
      baseSizeId: baseSizeByTemplate.get(template.id) ?? "20x20",
      variants: variantsByTemplate.get(template.id) ?? {},
    };
    const bytes = strToU8(pretty(payload));
    files[file] = bytes;
    manifest.files.push({ path: file, sha256: sha256(bytes), sizeBytes: bytes.byteLength });
    manifest.templates.push({
      id: template.id,
      slug: template.slug,
      name: template.name,
      file,
    });
  }

  const manifestBytes = strToU8(pretty(manifest));
  files["manifest.json"] = manifestBytes;
  const zip = zipSync(files, { level: 6 });
  const date = (input.now ?? new Date()).toISOString().slice(0, 10);
  return {
    filename: `luma-templates-${date}.zip`,
    bytes: zip,
    manifest,
  };
}

function parsePackage(bytes: Uint8Array): {
  manifest: PackageManifest;
  files: Record<string, Uint8Array>;
  templates: Array<z.infer<typeof templateFileSchema>>;
} {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new PackageValidationError(["The package is not a readable zip archive."]);
  }
  const manifestBytes = files["manifest.json"];
  if (!manifestBytes) throw new PackageValidationError(["The package has no manifest.json."]);
  let manifestJson: unknown;
  try {
    manifestJson = JSON.parse(strFromU8(manifestBytes));
  } catch {
    throw new PackageValidationError(["The package manifest is not valid JSON."]);
  }
  const parsed = manifestSchema.safeParse(manifestJson);
  if (!parsed.success) {
    throw new PackageValidationError(
      parsed.error.issues.map((issue) => `Manifest ${issue.path.join(".")}: ${issue.message}`),
    );
  }
  const manifest = parsed.data;
  const issues: string[] = [];
  for (const file of manifest.files) {
    const data = files[file.path];
    if (!data) {
      issues.push(`The package is missing ${file.path}.`);
      continue;
    }
    if (data.byteLength !== file.sizeBytes) {
      issues.push(`${file.path} has the wrong size.`);
    }
    if (sha256(data) !== file.sha256) issues.push(`${file.path} failed its checksum.`);
  }
  for (const asset of manifest.assets) {
    if (asset.file && !files[asset.file]) issues.push(`Asset ${asset.name} is missing its file.`);
    if (asset.licence.trim().length === 0) {
      issues.push(`Asset ${asset.name} has no licence.`);
    }
  }
  const templates: Array<z.infer<typeof templateFileSchema>> = [];
  for (const entry of manifest.templates) {
    const data = files[entry.file];
    if (!data) {
      issues.push(`Template ${entry.slug} is missing ${entry.file}.`);
      continue;
    }
    let json: unknown;
    try {
      json = JSON.parse(strFromU8(data));
    } catch {
      issues.push(`Template ${entry.slug} is not valid JSON.`);
      continue;
    }
    const template = templateFileSchema.safeParse(json);
    if (!template.success) {
      issues.push(
        ...template.error.issues.map(
          (issue) => `Template ${entry.slug} ${issue.path.join(".")}: ${issue.message}`,
        ),
      );
      continue;
    }
    templates.push(template.data);
  }
  if (issues.length > 0) throw new PackageValidationError(issues);
  return { manifest, files, templates };
}

function packageTemplateAssetRefs(payload: z.infer<typeof templateFileSchema>): string[] {
  const refs = new Set<string>([
    ...payload.template.assetIds,
    ...(payload.template.coverAssetId ? [payload.template.coverAssetId] : []),
    ...payload.template.galleryAssets.map((item) => item.assetId),
    ...referencedAssets(
      {
        assetIds: payload.template.assetIds,
        coverAssetId: payload.template.coverAssetId,
        galleryAssets: payload.template.galleryAssets,
      } as unknown as typeof templates.$inferSelect,
      payload.document,
    ),
    ...referencedAssets(
      {
        assetIds: [],
        coverAssetId: null,
        galleryAssets: [],
      } as unknown as typeof templates.$inferSelect,
      payload.variants ?? {},
    ),
  ]);
  return [...refs];
}

function remapDocument(value: unknown, assetMap: Map<string, string>, templateId: string): unknown {
  const mapId = (id: string): string => assetMap.get(id) ?? id;

  const remapValue = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map((entry) => remapValue(entry));
    if (!node || typeof node !== "object") return node;
    const record = node as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(record)) {
      if (key === "assets" && entry && typeof entry === "object" && !Array.isArray(entry)) {
        const assets = entry as Record<string, unknown>;
        const remappedAssets: Record<string, unknown> = {};
        for (const [oldKey, rawAsset] of Object.entries(assets)) {
          if (!rawAsset || typeof rawAsset !== "object" || Array.isArray(rawAsset)) {
            remappedAssets[mapId(oldKey)] = remapValue(rawAsset);
            continue;
          }
          const asset = structuredClone(rawAsset) as Record<string, unknown>;
          const oldTemplateId =
            typeof asset.templateAssetId === "string" ? asset.templateAssetId : null;
          const mappedTemplateId = oldTemplateId ? mapId(oldTemplateId) : null;
          const oldPhotoId = typeof asset.photoId === "string" ? asset.photoId : null;
          const mappedKey = mapId(oldKey);
          let mappedPhotoId = oldPhotoId ? mapId(oldPhotoId) : null;
          if (mappedPhotoId && mappedKey !== oldKey && oldPhotoId === oldKey) {
            mappedPhotoId = mappedKey;
          }
          if (
            mappedPhotoId &&
            mappedTemplateId &&
            mappedPhotoId === oldPhotoId &&
            oldPhotoId === oldTemplateId
          ) {
            mappedPhotoId = mappedTemplateId;
          }
          let mappedAssetKey = mappedKey;
          if (mappedAssetKey === oldKey && oldPhotoId === oldKey && mappedPhotoId) {
            mappedAssetKey = mappedPhotoId;
          }
          if (mappedAssetKey === oldKey && oldTemplateId === oldKey && mappedTemplateId) {
            mappedAssetKey = mappedTemplateId;
          }
          if (mappedTemplateId) asset.templateAssetId = mappedTemplateId;
          if (mappedPhotoId) asset.photoId = mappedPhotoId;
          remappedAssets[mappedAssetKey] = remapValue(asset);
        }
        next[key] = remappedAssets;
        continue;
      }
      if (
        typeof entry === "string" &&
        (key === "templateAssetId" ||
          key === "sampleAssetId" ||
          key === "samplePhotoId" ||
          key === "photoId" ||
          (key === "assetId" && record.type === "sticker") ||
          (key === "patternId" && record.type === "pattern"))
      ) {
        next[key] = mapId(entry);
      } else if (key === "stickerIds" && Array.isArray(entry)) {
        next[key] = entry.map((value) => (typeof value === "string" ? mapId(value) : value));
      } else if (key === "projectId" && entry === `template:${record.id}`) {
        next[key] = `template:${templateId}`;
      } else {
        next[key] = remapValue(entry);
      }
    }
    return next;
  };

  return remapValue(value);
}

function uniqueSlug(base: string, existing: Set<string>): string {
  let candidate = `${base}-imported`;
  let index = 2;
  while (existing.has(candidate)) {
    candidate = `${base}-imported-${index}`;
    index += 1;
  }
  return candidate;
}

export async function importTemplatePackage(
  db: Database,
  storage: ObjectStorage,
  input: ImportTemplatePackageInput,
): Promise<ImportTemplatePackageResult> {
  const { manifest, files, templates: packageTemplates } = parsePackage(input.bytes);
  const policy = input.conflictPolicy ?? "rename";
  const warnings: string[] = [];
  const existingTemplates = await db
    .select({ slug: templates.slug, status: templates.status })
    .from(templates);
  const existingSlugs = new Set(existingTemplates.map((entry) => entry.slug));
  const takenSlugs = new Set(existingSlugs);
  const previews: ImportPreviewTemplate[] = [];
  for (const entry of manifest.templates) {
    const payload = packageTemplates.find((template) => template.template.slug === entry.slug);
    if (!payload) continue;
    let action: ImportPreviewTemplate["action"] = "create";
    let nextSlug = entry.slug;
    if (takenSlugs.has(entry.slug)) {
      const existing = existingTemplates.find((template) => template.slug === entry.slug);
      if (policy === "fail") {
        throw new PackageValidationError([
          `A template with slug ${entry.slug} already exists (${existing?.status ?? "unknown"}).`,
        ]);
      }
      if (policy === "skip") {
        action = "skip";
      } else {
        action = "rename";
        nextSlug = uniqueSlug(entry.slug, takenSlugs);
        takenSlugs.add(nextSlug);
      }
    } else {
      takenSlugs.add(nextSlug);
    }
    previews.push({
      sourceId: entry.id,
      slug: entry.slug,
      name: entry.name,
      action,
      nextSlug,
      assetCount: packageTemplateAssetRefs(payload).length,
    });
  }

  const assetManifestById = new Map(manifest.assets.map((asset) => [asset.id, asset]));
  for (const preview of previews) {
    if (preview.action === "skip") continue;
    const payload = packageTemplates.find((template) => template.template.slug === preview.slug);
    if (!payload) continue;
    const refs = new Set<string>(packageTemplateAssetRefs(payload));
    for (const assetId of refs) {
      if (!assetManifestById.has(assetId)) {
        throw new PackageValidationError([
          `Template ${preview.name} references asset ${assetId}, which is not in the package.`,
        ]);
      }
    }
    for (const item of payload.template.galleryAssets) {
      if (!item.alt.trim()) {
        throw new PackageValidationError([
          `Template ${preview.name} has a gallery image without alt text.`,
        ]);
      }
    }
  }

  const assetsToCreate = manifest.assets.filter((asset) => Boolean(asset.file));
  let createdAssets = 0;
  let reusedAssets = 0;
  let missingFiles = 0;
  const existingAssets = await db
    .select({ id: templateAssets.id, checksum: templateAssets.checksumSha256 })
    .from(templateAssets);
  const byChecksum = new Map(
    existingAssets
      .filter((asset): asset is { id: string; checksum: string } => Boolean(asset.checksum))
      .map((asset) => [asset.checksum, asset.id]),
  );
  if (!input.dryRun) {
    const assetMap = new Map<string, string>();
    for (const asset of assetsToCreate) {
      if (!asset.file) continue;
      const bytes = files[asset.file];
      if (!bytes) {
        missingFiles += 1;
        continue;
      }
      const checksum = sha256(bytes);
      const existingId = byChecksum.get(checksum);
      if (existingId) {
        assetMap.set(asset.id, existingId);
        reusedAssets += 1;
        continue;
      }
      const [created] = await db
        .insert(templateAssets)
        .values({
          name: asset.name,
          kind: asset.kind,
          url: "",
          mimeType: asset.mimeType,
          sizeBytes: bytes.byteLength,
          widthPx: asset.widthPx,
          heightPx: asset.heightPx,
          licence: asset.licence,
          licenceUrl: asset.licenceUrl,
          attribution: asset.attribution,
          source: asset.source,
          tags: asset.tags,
          publicUse: asset.publicUse,
          originalFilename: asset.originalFilename,
          checksumSha256: checksum,
          processingState: "processing",
          currentVersion: 1,
          metadata: { importedFromPackage: true },
          createdBy: input.actorUserId ?? null,
        })
        .returning();
      if (!created) throw new PackageValidationError([`Could not import ${asset.name}.`]);
      const bucket = process.env.S3_BUCKET_ORIGINALS ?? "luma-originals";
      const key = `template-assets/${created.id}/v1/${safeFilename(asset.originalFilename, "original.bin")}`;
      await storage.putObject({
        bucket,
        key,
        body: bytes,
        mimeType: asset.mimeType,
        metadata: { assetId: created.id, version: "1", imported: "true" },
      });
      await db.insert(templateAssetVersions).values({
        assetId: created.id,
        version: 1,
        originalFilename: safeFilename(asset.originalFilename, "original.bin"),
        bucket,
        objectKey: key,
        mimeType: asset.mimeType,
        sizeBytes: bytes.byteLength,
        checksumSha256: checksum,
        widthPx: asset.widthPx,
        heightPx: asset.heightPx,
        createdBy: input.actorUserId ?? null,
      });
      await db
        .update(templateAssets)
        .set({ storageBucket: bucket, storageKey: key })
        .where(eq(templateAssets.id, created.id));
      assetMap.set(asset.id, created.id);
      byChecksum.set(checksum, created.id);
      createdAssets += 1;
      await input.enqueueAsset?.({ assetId: created.id, version: 1 });
    }

    const [seriesRows, groupRows] = await Promise.all([
      db.select().from(series),
      db.select().from(catalogGroups),
    ]);
    const seriesByKey = new Map(seriesRows.map((row) => [row.key, row]));
    const groupByKey = new Map(groupRows.map((row) => [row.key, row]));
    const createdTemplateIds: string[] = [];
    for (const preview of previews) {
      if (preview.action === "skip") continue;
      const payload = packageTemplates.find((template) => template.template.slug === preview.slug);
      if (!payload) continue;
      const source = payload.template;
      const seriesRow = seriesByKey.get(source.seriesKey) ?? seriesRows[0];
      if (!seriesRow)
        throw new PackageValidationError(["No series exists for imported templates."]);
      if (!seriesByKey.has(source.seriesKey)) {
        warnings.push(`Series ${source.seriesKey} was missing; ${seriesRow.name} was used.`);
      }
      const remappedCover = source.coverAssetId ? assetMap.get(source.coverAssetId) : null;
      const remappedGallery = source.galleryAssets.flatMap((item) => {
        const assetId = assetMap.get(item.assetId);
        return assetId ? [{ ...item, assetId }] : [];
      });
      if (remappedGallery.length !== source.galleryAssets.length) {
        warnings.push(`Some gallery images for ${source.name} had no packaged file.`);
      }
      const [created] = await db
        .insert(templates)
        .values({
          seriesId: seriesRow.id,
          key: `${source.key}-imported-${Date.now().toString(36)}`,
          slug: preview.nextSlug,
          name: source.name,
          description: source.description,
          coverImageUrl: "",
          coverAssetId: remappedCover,
          coverAlt: source.coverAlt,
          coverFocusX: source.coverFocusX,
          coverFocusY: source.coverFocusY,
          galleryAssets: remappedGallery,
          gallery: remappedGallery.length > 0 ? [] : source.gallery,
          priceFromMinor: source.priceFromMinor,
          currency: source.currency,
          status: "draft",
          isCustom: source.isCustom,
          sortOrder: source.sortOrder,
          featured: false,
          tags: source.tags,
          availableSizes: source.availableSizes,
          availableBindings: source.availableBindings,
          offerAutoAdaptedSizes: source.offerAutoAdaptedSizes ?? false,
          minPages: source.minPages,
          maxPages: source.maxPages,
          translationKey: source.translationKey,
          assetIds: source.assetIds.flatMap((id) => {
            const mapped = assetMap.get(id);
            return mapped ? [mapped] : [];
          }),
          metadata: {
            ...source.metadata,
            importedAt: new Date().toISOString(),
            importedFromTemplate: preview.sourceId,
            templatePackageVersion: PACKAGE_FORMAT_VERSION,
            importedBy: input.actorUserId ?? null,
          },
        })
        .returning();
      if (!created) throw new PackageValidationError([`Could not import ${source.name}.`]);
      createdTemplateIds.push(created.id);
      for (const groupKey of source.groupKeys) {
        const group = groupByKey.get(groupKey);
        if (!group) {
          warnings.push(`Catalog group ${groupKey} was missing for ${source.name}.`);
          continue;
        }
        await db.insert(templateGroups).values({ templateId: created.id, groupId: group.id });
      }
      const document = remapDocument(payload.document, assetMap, created.id) as Record<
        string,
        unknown
      >;
      const documentRecord = document as {
        projectId?: string;
        template?: { id?: string };
      };
      if (documentRecord.template) documentRecord.template.id = created.id;
      documentRecord.projectId = `template:${created.id}`;
      const parsedBaseDocument = ensureTemplateOriginIds(documentSchema.parse(document));
      const importedBaseDocument = parsedBaseDocument as unknown as Record<string, unknown>;
      const oldBaseFingerprints = basePageFingerprints(documentSchema.parse(payload.document));
      const newBaseFingerprints = basePageFingerprints(parsedBaseDocument);
      const parsedVariants = templateVariantsSchema.safeParse(payload.variants ?? {});
      if (!parsedVariants.success) {
        throw new PackageValidationError([
          `Template ${source.name} has invalid size variants: ${parsedVariants.error.issues[0]?.message ?? "invalid data"}.`,
        ]);
      }
      const importedVariants: Record<string, TemplateSizeVariant> = {};
      for (const [sizeKey, variant] of Object.entries(parsedVariants.data)) {
        if (variant.sizeKey !== sizeKey) {
          throw new PackageValidationError([
            `Template ${source.name} has a variant key mismatch for ${sizeKey}.`,
          ]);
        }
        const remappedVariant = remapDocument(variant.document, assetMap, created.id) as Record<
          string,
          unknown
        >;
        const variantRecord = remappedVariant as {
          projectId?: string;
          template?: { id?: string; name?: string; version?: number };
        };
        if (variantRecord.template) {
          variantRecord.template.id = created.id;
          variantRecord.template.name = created.name;
          variantRecord.template.version = 1;
        }
        variantRecord.projectId = `template:${created.id}`;
        const mappedDocument = ensureTemplateOriginIds(
          documentSchema.parse(remappedVariant) as PhotoBookDocument,
        );
        const mappedPages = Object.fromEntries(
          Object.entries(variant.pages).map(([pageKey, meta]) => {
            const oldFingerprint = oldBaseFingerprints.get(pageKey);
            const newFingerprint = newBaseFingerprints.get(pageKey);
            return [
              pageKey,
              oldFingerprint && newFingerprint && meta.baseFingerprint === oldFingerprint
                ? { ...meta, baseFingerprint: newFingerprint }
                : meta,
            ];
          }),
        );
        const mappedVariant: TemplateSizeVariant = {
          ...variant,
          document: mappedDocument,
          pages: mappedPages,
        };
        const mismatch = validateTemplateSizeVariant(mappedVariant, created.id).filter(
          (issue) =>
            issue.code === "variant-template-mismatch" || issue.code === "variant-size-mismatch",
        );
        if (mismatch.length > 0) {
          throw new PackageValidationError([
            `Template ${source.name} variant ${sizeKey}: ${mismatch.map((issue) => issue.message).join(" ")}`,
          ]);
        }
        importedVariants[sizeKey] = mappedVariant;
      }
      const baseSizeId = payload.baseSizeId ?? parsedBaseDocument.product.size ?? "20x20";
      await db.insert(templateVersions).values({
        templateId: created.id,
        version: 1,
        status: "draft",
        document: importedBaseDocument,
        baseSizeId,
        variants: importedVariants as unknown as Record<string, unknown>,
        changeSummary: "Imported template package",
        createdBy: input.actorUserId ?? null,
      });
      if (input.actorUserId) {
        await writeAudit(db, {
          actorUserId: input.actorUserId,
          action: "template.package_import",
          entityType: "template",
          entityId: created.id,
          ...(input.requestId ? { requestId: input.requestId } : {}),
          metadata: { slug: preview.nextSlug, sourceId: preview.sourceId },
        });
      }
    }
    return {
      dryRun: false,
      templates: previews,
      assets: { created: createdAssets, reused: reusedAssets, missingFiles },
      warnings,
      createdTemplateIds,
    };
  }

  let previewCreated = 0;
  let previewReused = 0;
  for (const asset of assetsToCreate) {
    if (!asset.file) continue;
    const bytes = files[asset.file];
    if (!bytes) continue;
    if (byChecksum.has(sha256(bytes))) previewReused += 1;
    else previewCreated += 1;
  }

  return {
    dryRun: true,
    templates: previews,
    assets: {
      created: previewCreated,
      reused: previewReused,
      missingFiles: manifest.assets.filter((asset) => asset.file === null).length,
    },
    warnings,
    createdTemplateIds: [],
  };
}
