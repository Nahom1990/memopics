import type { Database } from "@photobook/db";
import { templateAssets, templateVersions, templates } from "@photobook/db/schema";
import type { S3ObjectStorage } from "@photobook/storage";
import { and, desc, eq, inArray } from "drizzle-orm";

import { env } from "../env";
import { resolveStorage } from "./storage";

export const templateAssetKinds = [
  "sticker",
  "background",
  "sample_photo",
  "logo",
  "font",
  "cover_image",
] as const;

export type TemplateAssetKind = (typeof templateAssetKinds)[number];

export interface StoredDerivative {
  bucket: string;
  key: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface TemplateAssetTemplateRef {
  id: string;
  name: string;
  slug: string;
  status: "draft" | "published" | "unpublished" | "archived";
}

export interface AssetUsage {
  count: number;
  published: TemplateAssetTemplateRef[];
  templates: TemplateAssetTemplateRef[];
}

export interface AdminAssetView {
  id: string;
  name: string;
  kind: TemplateAssetKind;
  url: string;
  thumbUrl: string;
  previewUrl: string;
  cardUrl: string;
  editUrl: string;
  socialUrl: string;
  originalUrl: string | null;
  mimeType: string;
  sizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  licence: string;
  licenceUrl: string | null;
  attribution: string | null;
  source: string | null;
  tags: string[];
  publicUse: boolean;
  sanitised: boolean;
  processingState: "uploading" | "processing" | "ready" | "failed";
  currentVersion: number;
  failureReason: string | null;
  dpi: Record<string, unknown>;
  warnings: Array<{ code: string; message: string }>;
  sanitisedRemoved: string[];
  originalFilename: string | null;
  storageBucket: string | null;
  storageKey: string | null;
  detectedMimeType: string | null;
  checksumSha256: string | null;
  derivatives: Record<string, StoredDerivative>;
  metadata: Record<string, unknown>;
  usage: AssetUsage;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

function arrayOfStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function sanitisedRemoved(metadata: Record<string, unknown>): string[] {
  return arrayOfStrings(metadata.sanitisedRemoved);
}

export function derivativeFor(
  row: typeof templateAssets.$inferSelect,
  variant: string,
): StoredDerivative | null {
  const raw = row.derivatives?.[variant];
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (
    typeof record.bucket !== "string" ||
    typeof record.key !== "string" ||
    typeof record.mimeType !== "string"
  ) {
    return null;
  }
  return {
    bucket: record.bucket,
    key: record.key,
    mimeType: record.mimeType,
    width: Number(record.width ?? 0),
    height: Number(record.height ?? 0),
    sizeBytes: Number(record.sizeBytes ?? 0),
  };
}

export async function signAssetVariant(
  row: typeof templateAssets.$inferSelect,
  variant: "thumb" | "card" | "preview" | "detail" | "edit" | "social",
  storage: S3ObjectStorage | null = resolveStorage(),
  expiresInSeconds = env.ASSET_SIGNED_URL_EXPIRY_SECONDS,
): Promise<string> {
  const derivative = derivativeFor(row, variant);
  if (!derivative || !storage) return row.url;
  return storage.signedGetUrl({
    bucket: derivative.bucket,
    key: derivative.key,
    expiresInSeconds,
    responseContentDisposition: "inline",
  });
}

export async function mapAdminAsset(
  row: typeof templateAssets.$inferSelect,
  usage: AssetUsage,
  storage: S3ObjectStorage | null = resolveStorage(),
): Promise<AdminAssetView> {
  const [thumbUrl, cardUrl, previewUrl, editUrl, socialUrl] = await Promise.all([
    signAssetVariant(row, "thumb", storage),
    signAssetVariant(row, "card", storage),
    signAssetVariant(row, "detail", storage),
    signAssetVariant(row, "edit", storage),
    signAssetVariant(row, "social", storage),
  ]);
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    url: thumbUrl || row.url,
    thumbUrl: thumbUrl || row.url,
    previewUrl: previewUrl || row.url,
    cardUrl: cardUrl || row.url,
    editUrl: editUrl || row.url,
    socialUrl: socialUrl || row.url,
    originalUrl: row.storageKey ? await signAssetVariant(row, "edit", storage) : row.url || null,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    widthPx: row.widthPx,
    heightPx: row.heightPx,
    licence: row.licence,
    licenceUrl: row.licenceUrl,
    attribution: row.attribution,
    source: row.source,
    tags: arrayOfStrings(row.tags),
    publicUse: row.publicUse,
    sanitised: row.sanitised,
    processingState: row.processingState,
    currentVersion: row.currentVersion,
    failureReason: row.failureReason,
    dpi: row.dpi,
    warnings: Array.isArray(row.warnings)
      ? row.warnings.filter(
          (entry): entry is { code: string; message: string } =>
            typeof entry === "object" &&
            entry !== null &&
            typeof (entry as { code?: unknown }).code === "string" &&
            typeof (entry as { message?: unknown }).message === "string",
        )
      : [],
    sanitisedRemoved: sanitisedRemoved(row.metadata),
    originalFilename: row.originalFilename,
    storageBucket: row.storageBucket,
    storageKey: row.storageKey,
    detectedMimeType: row.detectedMimeType,
    checksumSha256: row.checksumSha256,
    derivatives: Object.fromEntries(
      ["thumb", "card", "detail", "edit", "social"]
        .map((variant) => [variant, derivativeFor(row, variant)] as const)
        .filter((entry): entry is [string, StoredDerivative] => entry[1] !== null),
    ),
    metadata: row.metadata,
    usage,
    isActive: row.isActive,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function documentAssetIds(document: unknown): string[] {
  const refs = new Set<string>();
  const stack: unknown[] = [document];
  while (stack.length > 0) {
    const value = stack.pop();
    if (Array.isArray(value)) {
      stack.push(...value);
      continue;
    }
    if (!value || typeof value !== "object") continue;
    const record = value as Record<string, unknown>;
    if (typeof record.templateAssetId === "string") refs.add(record.templateAssetId);
    if (typeof record.sampleAssetId === "string") refs.add(record.sampleAssetId);
    for (const child of Object.values(record)) {
      if (child && typeof child === "object") stack.push(child);
    }
  }
  return [...refs];
}

export function cleanAssetFromDocument(
  document: Record<string, unknown>,
  assetId: string,
): { document: Record<string, unknown>; changed: boolean } {
  const next = structuredClone(document);
  let changed = false;
  const stack: unknown[] = [next];
  while (stack.length > 0) {
    const value = stack.pop();
    if (Array.isArray(value)) {
      stack.push(...value);
      continue;
    }
    if (!value || typeof value !== "object") continue;
    const record = value as Record<string, unknown>;
    const manifest = record.assets;
    if (manifest && typeof manifest === "object" && !Array.isArray(manifest)) {
      const assets = manifest as Record<string, unknown>;
      if (assetId in assets) {
        delete assets[assetId];
        changed = true;
      }
      for (const [key, entry] of Object.entries(assets)) {
        if (
          entry &&
          typeof entry === "object" &&
          (entry as { templateAssetId?: unknown }).templateAssetId === assetId
        ) {
          delete assets[key];
          changed = true;
        }
      }
    }
    if (record.type === "photo-frame") {
      if (record.photoId === assetId) {
        record.photoId = null;
        changed = true;
      }
      const slot = record.templatePhotoSlot;
      if (slot && typeof slot === "object" && !Array.isArray(slot)) {
        const photoSlot = slot as Record<string, unknown>;
        if (photoSlot.sampleAssetId === assetId) {
          photoSlot.sampleAssetId = null;
          changed = true;
        }
        if (photoSlot.samplePhotoId === assetId) {
          photoSlot.samplePhotoId = null;
          changed = true;
        }
      }
    }
    if (record.sampleAssetId === assetId) {
      record.sampleAssetId = null;
      changed = true;
    }
    for (const child of Object.values(record)) {
      if (child && typeof child === "object") stack.push(child);
    }
  }
  return { document: next, changed };
}

function templateRefsFromRow(
  row: {
    id: string;
    name: string;
    slug: string;
    status: "draft" | "published" | "unpublished" | "archived";
    assetIds: unknown;
    coverAssetId: string | null;
    galleryAssets: unknown;
  },
  documentRefs: string[] = [],
): string[] {
  const refs = new Set(arrayOfStrings(row.assetIds));
  if (row.coverAssetId) refs.add(row.coverAssetId);
  if (Array.isArray(row.galleryAssets)) {
    for (const entry of row.galleryAssets) {
      if (entry && typeof entry === "object") {
        const assetId = (entry as { assetId?: unknown }).assetId;
        if (typeof assetId === "string") refs.add(assetId);
      }
    }
  }
  for (const assetId of documentRefs) refs.add(assetId);
  return [...refs];
}

export async function loadAssetUsage(db: Database): Promise<Map<string, AssetUsage>> {
  const rows = await db
    .select({
      id: templates.id,
      name: templates.name,
      slug: templates.slug,
      status: templates.status,
      assetIds: templates.assetIds,
      coverAssetId: templates.coverAssetId,
      galleryAssets: templates.galleryAssets,
    })
    .from(templates)
    .orderBy(desc(templates.updatedAt));
  const versionRows = await db
    .select({
      templateId: templateVersions.templateId,
      status: templateVersions.status,
      document: templateVersions.document,
    })
    .from(templateVersions);
  const documentRefs = new Map<string, Set<string>>();
  for (const version of versionRows) {
    if (version.status !== "draft" && version.status !== "published") continue;
    const refs = documentRefs.get(version.templateId) ?? new Set<string>();
    for (const assetId of documentAssetIds(version.document)) refs.add(assetId);
    documentRefs.set(version.templateId, refs);
  }

  const usage = new Map<string, AssetUsage>();
  for (const row of rows) {
    const ref = {
      id: row.id,
      name: row.name,
      slug: row.slug,
      status: row.status,
    } satisfies TemplateAssetTemplateRef;
    for (const assetId of templateRefsFromRow(row, [...(documentRefs.get(row.id) ?? [])])) {
      const current = usage.get(assetId) ?? { count: 0, published: [], templates: [] };
      current.count += 1;
      current.templates.push(ref);
      if (row.status === "published") current.published.push(ref);
      usage.set(assetId, current);
    }
  }
  return usage;
}

export async function assetUsage(db: Database, assetId: string): Promise<AssetUsage> {
  return (await loadAssetUsage(db)).get(assetId) ?? { count: 0, published: [], templates: [] };
}

export async function loadAssetsByIds(
  db: Database,
  ids: string[],
): Promise<Map<string, typeof templateAssets.$inferSelect>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select()
    .from(templateAssets)
    .where(and(inArray(templateAssets.id, unique), eq(templateAssets.isActive, true)));
  return new Map(rows.map((row) => [row.id, row]));
}
