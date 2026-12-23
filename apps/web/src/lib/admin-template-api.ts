import { migrateDocument, type PhotoBookDocument } from "@photobook/document";

export type TemplateVariantStatus = "auto" | "reviewed" | "custom" | "unavailable";
export type TemplateVariantAdaptation = "auto" | "locked";

export interface TemplateVariantPageMeta {
  sourcePageKey?: string;
  adaptation?: TemplateVariantAdaptation;
  tier?: "uniform" | "constraint" | "relayout";
  needsReview?: boolean;
  baseChanged?: boolean;
  issueCount?: number;
  report?: unknown;
  [key: string]: unknown;
}

export interface TemplateSizeVariant {
  sizeKey: string;
  status: TemplateVariantStatus;
  document: PhotoBookDocument;
  pages: Record<string, TemplateVariantPageMeta>;
  report?: unknown;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

export type AdminTemplateVariants = Record<string, TemplateSizeVariant>;

export interface TemplateVariantMatrixCell {
  sizeKey: string;
  status: "auto" | "reviewed" | "custom" | "unavailable" | "missing" | "locked" | "needs_review";
  adaptation: TemplateVariantAdaptation | null;
  needsReview: boolean;
  baseChanged: boolean;
  issueCount: number;
  tier: "uniform" | "constraint" | "relayout" | null;
}

export interface TemplateVariantMatrixRow {
  spreadId: string;
  spreadLabel: string;
  pageKey: string;
  isCover: boolean;
  cells: TemplateVariantMatrixCell[];
}

export interface TemplateVariantMatrixColumn {
  sizeKey: string;
  label: string;
  enabled: boolean;
  bindingAllowed: boolean;
  printable: boolean;
  inHouse: boolean;
  readyToGenerate: boolean;
  needsSetup: string[];
  row: {
    sizeKey: string;
    status: TemplateVariantStatus | "missing";
    hasVariant: boolean;
    needsReviewCount: number;
    lockedCount: number;
    baseChangedCount: number;
    issueCount: number;
    pageCount: number;
    outOfDatePageKeys: string[];
    variantCriticalIssues: number;
    variantWarningIssues: number;
    offered: boolean;
  };
}

export interface TemplateVariantMatrix {
  templateId: string;
  baseSizeId: string;
  offerAutoAdaptedSizes: boolean;
  binding: string;
  cover: string;
  pageCount: number;
  columns: TemplateVariantMatrixColumn[];
  rows: TemplateVariantMatrixRow[];
}

import { publicEnv } from "@/env.public";

export interface AdminTemplateVersion {
  id: string;
  version: number;
  status: "draft" | "published" | "archived";
  changeSummary: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  createdBy: string | null;
  publishedBy: string | null;
  previewAssets?: Array<Record<string, unknown>>;
  baseSizeId?: string;
  variantSummary?: Record<
    string,
    { status: TemplateVariantStatus; pageCount: number; needsReview: number; locked: number }
  >;
  diff?: AdminVersionDiff | null;
}

export interface AdminVersionDiff {
  fromVersion: number | null;
  toVersion: number;
  spreadsAdded: number;
  spreadsRemoved: number;
  elementsAdded: number;
  elementsRemoved: number;
  elementsChanged: number;
  textChanged: number;
  photosChanged: number;
  themeChanged: boolean;
  pageCountDelta: number;
}

export interface AdminTemplateVersionDocument extends AdminTemplateVersion {
  document: PhotoBookDocument;
  variants?: AdminTemplateVariants;
}

export interface TemplateGalleryAsset {
  assetId: string;
  alt: string;
  focusX: number;
  focusY: number;
}

export interface AdminTemplateSummary {
  id: string;
  key: string;
  slug: string;
  name: string;
  description: string | null;
  coverImageUrl: string;
  coverAssetId: string | null;
  coverAlt: string | null;
  coverFocusX: number;
  coverFocusY: number;
  galleryAssets: TemplateGalleryAsset[];
  priceFromMinor: number;
  currency: string;
  status: "draft" | "published" | "unpublished" | "archived";
  isCustom: boolean;
  sortOrder: number;
  featured: boolean;
  tags: string[];
  gallery: string[];
  availableSizes: string[];
  availableBindings: string[];
  offerAutoAdaptedSizes?: boolean;
  minPages: number;
  maxPages: number;
  translationKey: string | null;
  assetIds: string[];
  usageCount: number;
  lastEditedBy: string | null;
  metadata: Record<string, unknown>;
  series: { id: string; key: string; slug: string; name: string };
  publishedVersion: AdminTemplateVersion | null;
  draftVersion: AdminTemplateVersion | null;
  versionCount: number;
  updatedAt: string;
}

export interface AdminTemplateDetail extends AdminTemplateSummary {
  groups: Array<{ id: string; key: string; slug: string; name: string }>;
  versions: AdminTemplateVersion[];
  draft: AdminTemplateVersionDocument | null;
  published: AdminTemplateVersionDocument | null;
}

export interface AssetUsageRef {
  id: string;
  name: string;
  slug: string;
  status: "draft" | "published" | "unpublished" | "archived";
}

export interface AssetUsage {
  count: number;
  published: AssetUsageRef[];
  templates: AssetUsageRef[];
}

export interface AssetWarning {
  code: string;
  message: string;
}

export interface AssetDerivative {
  bucket: string;
  key: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface TemplateAsset {
  id: string;
  name: string;
  kind: "sticker" | "background" | "sample_photo" | "logo" | "font" | "cover_image";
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
  warnings: AssetWarning[];
  sanitisedRemoved: string[];
  originalFilename: string | null;
  storageBucket: string | null;
  storageKey: string | null;
  detectedMimeType: string | null;
  checksumSha256: string | null;
  derivatives: Record<string, AssetDerivative>;
  metadata: Record<string, unknown>;
  usage: AssetUsage;
  usageCount?: number;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssetVersion {
  id: string;
  version: number;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  checksumSha256: string | null;
  warnings: AssetWarning[];
  dpi: Record<string, unknown>;
  metadata: Record<string, unknown>;
  createdBy: string | null;
  createdAt: string;
}

export interface AssetUploadInit {
  assetId: string;
  uploadId: string;
  version: number;
  key: string;
  partSizeBytes: number;
  totalParts: number;
  expiresAt: string;
  parts: Array<{ partNumber: number; sizeBytes: number; url: string }>;
}

export interface IncompleteAssetUpload {
  uploadId: string;
  assetId: string;
  name: string;
  kind: TemplateAsset["kind"];
  version: number;
  filename: string;
  sizeBytes: number;
  partSizeBytes: number;
  totalParts: number;
  expiresAt: string;
  uploadedParts: number[];
  thumbUrl: string;
  processingState: TemplateAsset["processingState"];
}

export interface TemplatePackagePreview {
  dryRun: boolean;
  templates: Array<{
    sourceId: string;
    slug: string;
    name: string;
    action: "create" | "rename" | "skip";
    nextSlug: string;
    assetCount: number;
  }>;
  assets: { created: number; reused: number; missingFiles: number };
  warnings: string[];
  createdTemplateIds: string[];
}

function assetQueryString(query: {
  kind?: string;
  q?: string;
  tag?: string;
  licence?: string;
  usage?: "used" | "unused";
  includeArchived?: boolean;
  limit?: number;
}): string {
  const params = new URLSearchParams();
  if (query.kind) params.set("kind", query.kind);
  if (query.q) params.set("q", query.q);
  if (query.tag) params.set("tag", query.tag);
  if (query.licence) params.set("licence", query.licence);
  if (query.usage) params.set("usage", query.usage);
  if (query.includeArchived) params.set("includeArchived", "true");
  if (query.limit) params.set("limit", String(query.limit));
  return params.size > 0 ? `?${params.toString()}` : "";
}

export async function fetchAdminAssets(
  query: {
    kind?: string;
    q?: string;
    tag?: string;
    licence?: string;
    usage?: "used" | "unused";
    includeArchived?: boolean;
    limit?: number;
  } = {},
): Promise<{ items: TemplateAsset[]; total: number }> {
  return request(`/v1/admin/assets${assetQueryString(query)}`);
}

export async function fetchAdminAsset(
  id: string,
): Promise<{ asset: TemplateAsset; versions: AssetVersion[] }> {
  return request(`/v1/admin/assets/${id}`);
}

export async function initAssetUpload(input: {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  name: string;
  kind: TemplateAsset["kind"];
  licence: string;
  licenceType?: string;
  licenceUrl?: string | null;
  attribution?: string | null;
  source?: string | null;
  tags: string[];
  publicUse: boolean;
}): Promise<AssetUploadInit> {
  return request("/v1/admin/assets/uploads", { method: "POST", body: input });
}

export async function initAssetReplace(
  assetId: string,
  input: { filename: string; mimeType: string; sizeBytes: number },
): Promise<AssetUploadInit> {
  return request(`/v1/admin/assets/${assetId}/uploads`, { method: "POST", body: input });
}

export async function signAssetUploadParts(
  uploadId: string,
  partNumbers: number[],
): Promise<{ parts: AssetUploadInit["parts"]; uploadedParts: number[] }> {
  return request(`/v1/admin/assets/uploads/${uploadId}/parts`, {
    method: "POST",
    body: { partNumbers },
  });
}

export async function completeAssetUpload(
  uploadId: string,
  parts: Array<{ partNumber: number; etag: string }>,
): Promise<{ assetId: string; uploadId: string; version: number; processingState: "processing" }> {
  return request(`/v1/admin/assets/uploads/${uploadId}/complete`, {
    method: "POST",
    body: { parts },
  });
}

export async function abortAssetUpload(
  uploadId: string,
): Promise<{ aborted: true; assetId: string }> {
  return request(`/v1/admin/assets/uploads/${uploadId}/abort`, { method: "POST", body: {} });
}

export async function fetchIncompleteAssetUploads(): Promise<{ items: IncompleteAssetUpload[] }> {
  return request("/v1/admin/assets/uploads");
}

export async function updateAdminAsset(
  id: string,
  input: {
    name?: string;
    kind?: TemplateAsset["kind"];
    licence?: string;
    licenceUrl?: string | null;
    attribution?: string | null;
    source?: string | null;
    tags?: string[];
    publicUse?: boolean;
    isActive?: boolean;
    metadata?: Record<string, unknown>;
  },
): Promise<TemplateAsset> {
  return request(`/v1/admin/assets/${id}`, { method: "PATCH", body: input });
}

export async function deleteAdminAsset(
  id: string,
  override = false,
): Promise<{ archived: boolean; deleted: boolean; usage: AssetUsage }> {
  return request(`/v1/admin/assets/${id}${override ? "?override=true" : ""}`, {
    method: "DELETE",
  });
}

export async function importAdminAssetUrl(input: {
  url: string;
  name: string;
  kind: TemplateAsset["kind"];
  licence: string;
  licenceUrl?: string | null;
  attribution?: string | null;
  source?: string | null;
  tags: string[];
  publicUse: boolean;
}): Promise<TemplateAsset> {
  return request("/v1/admin/assets/import-url", { method: "POST", body: input });
}

async function requestForm<T>(path: string, form: FormData): Promise<T> {
  const response = await fetch(apiUrl(path), {
    method: "POST",
    credentials: "include",
    body: form,
    cache: "no-store",
  });
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(messageFrom(body, `Request failed (${response.status})`));
  }
  return body as T;
}

export async function previewTemplatePackage(
  file: File,
  conflictPolicy: "rename" | "skip" | "fail" = "rename",
): Promise<TemplatePackagePreview> {
  const form = new FormData();
  form.set("package", file);
  return requestForm(`/v1/admin/templates/import/preview?conflictPolicy=${conflictPolicy}`, form);
}

export async function importTemplatePackageFile(
  file: File,
  conflictPolicy: "rename" | "skip" | "fail" = "rename",
): Promise<TemplatePackagePreview> {
  const form = new FormData();
  form.set("package", file);
  return requestForm(`/v1/admin/templates/import?conflictPolicy=${conflictPolicy}`, form);
}

export interface AdminProject {
  id: string;
  title: string;
  ownerEmail: string | null;
  guest: boolean;
  templateName: string | null;
  templateSlug: string | null;
  status: "draft" | "archived";
  lastEditedAt: string;
  createdAt: string;
}

export interface PublishResult {
  published: AdminTemplateVersion;
  warnings: Array<{ code: string; severity: string; message: string; remedy: string }>;
}

function apiUrl(path: string): string {
  return `${publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "")}${path}`;
}

function messageFrom(body: unknown, fallback: string): string {
  if (body && typeof body === "object") {
    const record = body as { detail?: unknown; title?: unknown };
    if (typeof record.detail === "string" && record.detail.length > 0) return record.detail;
    if (typeof record.title === "string" && record.title.length > 0) return record.title;
  }
  return fallback;
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(apiUrl(path), {
    method: init.method ?? "GET",
    credentials: "include",
    headers: {
      accept: "application/json",
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    cache: "no-store",
  });
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(messageFrom(body, `Request failed (${response.status})`));
  }
  return body as T;
}

function hydrateVariants(value: unknown): AdminTemplateVariants {
  if (!value || typeof value !== "object") return {};
  const result: AdminTemplateVariants = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    if (!entry.document || typeof entry.document !== "object") continue;
    let document: PhotoBookDocument;
    try {
      document = migrateDocument(entry.document);
    } catch {
      continue;
    }
    const pages =
      entry.pages && typeof entry.pages === "object"
        ? (entry.pages as Record<string, TemplateVariantPageMeta>)
        : {};
    result[key] = {
      ...entry,
      sizeKey: typeof entry.sizeKey === "string" ? entry.sizeKey : key,
      status:
        entry.status === "reviewed" || entry.status === "custom" || entry.status === "unavailable"
          ? entry.status
          : "auto",
      document,
      pages,
    };
  }
  return result;
}

function hydrateVersionDocument(
  version: AdminTemplateVersionDocument | null | undefined,
): AdminTemplateVersionDocument | null {
  if (!version) return null;
  return {
    ...version,
    document: migrateDocument(version.document),
    variants: hydrateVariants(version.variants),
  };
}

function hydrateTemplate(detail: AdminTemplateDetail): AdminTemplateDetail {
  return {
    ...detail,
    draft: hydrateVersionDocument(detail.draft),
    published: hydrateVersionDocument(detail.published),
  };
}

export async function fetchAdminTemplates(
  query: {
    q?: string;
    status?: string;
    seriesId?: string;
    groupId?: string;
    featured?: boolean;
    sort?: "sort" | "name" | "updated" | "usage";
    cursor?: string;
    limit?: number;
  } = {},
) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.seriesId) params.set("seriesId", query.seriesId);
  if (query.groupId) params.set("groupId", query.groupId);
  if (query.featured !== undefined) params.set("featured", String(query.featured));
  if (query.sort) params.set("sort", query.sort);
  if (query.cursor) params.set("cursor", query.cursor);
  if (query.limit) params.set("limit", String(query.limit));
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return request<{
    items: AdminTemplateSummary[];
    total: number;
    nextCursor: string | null;
  }>(`/v1/admin/templates${suffix}`);
}

export async function fetchAdminTemplate(id: string): Promise<AdminTemplateDetail> {
  return hydrateTemplate(await request<AdminTemplateDetail>(`/v1/admin/templates/${id}`));
}

export async function createAdminTemplate(input: {
  name: string;
  slug?: string;
  description?: string | null;
  seriesSlug?: string;
  priceFromMinor?: number;
  config?: { size: string; binding: string; cover: string; pageCount: number };
  themeKey?: string;
}): Promise<AdminTemplateDetail> {
  return hydrateTemplate(
    await request<AdminTemplateDetail>("/v1/admin/templates", {
      method: "POST",
      body: input,
    }),
  );
}

export async function updateAdminTemplate(
  id: string,
  input: {
    name?: string;
    slug?: string;
    description?: string | null;
    coverImageUrl?: string;
    coverAssetId?: string | null;
    coverAlt?: string | null;
    coverFocusX?: number;
    coverFocusY?: number;
    galleryAssets?: TemplateGalleryAsset[];
    priceFromMinor?: number;
    currency?: string;
    seriesId?: string;
    groupIds?: string[];
    metadata?: Record<string, unknown>;
    status?: "draft" | "published" | "unpublished" | "archived";
    tags?: string[];
    gallery?: string[];
    availableSizes?: string[];
    availableBindings?: string[];
    minPages?: number;
    maxPages?: number;
    featured?: boolean;
    translationKey?: string | null;
    assetIds?: string[];
    offerAutoAdaptedSizes?: boolean;
  },
): Promise<AdminTemplateDetail> {
  return hydrateTemplate(
    await request<AdminTemplateDetail>(`/v1/admin/templates/${id}`, {
      method: "PATCH",
      body: input,
    }),
  );
}

export async function saveAdminTemplateDraft(
  id: string,
  document: PhotoBookDocument,
  options: { baseSizeId?: string; variants?: AdminTemplateVariants } = {},
): Promise<AdminTemplateVersionDocument> {
  const result = await request<{ draft: AdminTemplateVersionDocument }>(
    `/v1/admin/templates/${id}/draft`,
    {
      method: "PUT",
      body: {
        document,
        ...(options.baseSizeId ? { baseSizeId: options.baseSizeId } : {}),
        ...(options.variants
          ? {
              variants: Object.fromEntries(
                Object.entries(options.variants).map(([key, variant]) => [
                  key,
                  {
                    ...variant,
                    document: variant.document,
                  },
                ]),
              ),
            }
          : {}),
      },
    },
  );
  return hydrateVersionDocument(result.draft)!;
}

export async function fetchTemplateVariantMatrix(id: string): Promise<TemplateVariantMatrix> {
  return request<TemplateVariantMatrix>(`/v1/admin/templates/${id}/variant-matrix`);
}

export async function generateTemplateVariants(
  id: string,
  input: { sizes?: string[]; all?: boolean } = {},
): Promise<{
  draft: AdminTemplateVersionDocument;
  generated: string[];
  skipped: Array<{ sizeKey: string; reason: string }>;
}> {
  const result = await request<{
    draft: AdminTemplateVersionDocument;
    generated: string[];
    skipped: Array<{ sizeKey: string; reason: string }>;
  }>(`/v1/admin/templates/${id}/variants/generate`, {
    method: "POST",
    body: input,
  });
  return { ...result, draft: hydrateVersionDocument(result.draft)! };
}

export async function patchAdminTemplateVariant(
  id: string,
  size: string,
  input: {
    document?: PhotoBookDocument;
    status?: TemplateVariantStatus;
    pages?: Record<string, { adaptation?: TemplateVariantAdaptation }>;
  },
): Promise<{ draft: AdminTemplateVersionDocument; variant: TemplateSizeVariant }> {
  const result = await request<{
    draft: AdminTemplateVersionDocument;
    variant: Record<string, unknown>;
  }>(`/v1/admin/templates/${id}/variants/${encodeURIComponent(size)}`, {
    method: "PATCH",
    body: input,
  });
  const draft = hydrateVersionDocument(result.draft)!;
  return {
    draft,
    variant: draft.variants?.[size] ?? hydrateVariants({ [size]: result.variant })[size]!,
  };
}

export async function adaptAdminTemplateVariant(
  id: string,
  size: string,
  pageKey?: string,
): Promise<{ draft: AdminTemplateVersionDocument; variant: TemplateSizeVariant }> {
  const result = await request<{
    draft: AdminTemplateVersionDocument;
    variant: Record<string, unknown>;
  }>(`/v1/admin/templates/${id}/variants/${encodeURIComponent(size)}/adapt`, {
    method: "POST",
    body: pageKey ? { pageKey } : {},
  });
  const draft = hydrateVersionDocument(result.draft)!;
  return {
    draft,
    variant: draft.variants?.[size] ?? hydrateVariants({ [size]: result.variant })[size]!,
  };
}

export async function setAdminTemplateVariantPageLock(
  id: string,
  size: string,
  pageKey: string,
  adaptation: TemplateVariantAdaptation,
): Promise<{ draft: AdminTemplateVersionDocument; variant: TemplateSizeVariant }> {
  const result = await request<{
    draft: AdminTemplateVersionDocument;
    variant: Record<string, unknown>;
  }>(
    `/v1/admin/templates/${id}/variants/${encodeURIComponent(size)}/pages/${encodeURIComponent(pageKey)}`,
    { method: "PATCH", body: { adaptation } },
  );
  const draft = hydrateVersionDocument(result.draft)!;
  return {
    draft,
    variant: draft.variants?.[size] ?? hydrateVariants({ [size]: result.variant })[size]!,
  };
}

export async function submitAdminTemplate(id: string, note?: string) {
  return request<AdminTemplateSummary>(`/v1/admin/templates/${id}/submit`, {
    method: "POST",
    body: { note },
  });
}

export async function publishAdminTemplate(
  id: string,
  input: {
    document?: PhotoBookDocument;
    baseSizeId?: string;
    variants?: AdminTemplateVariants;
    offerAutoAdaptedSizes?: boolean;
    changeSummary?: string;
    acknowledgeWarnings?: boolean;
  },
): Promise<PublishResult> {
  return request<PublishResult>(`/v1/admin/templates/${id}/publish`, {
    method: "POST",
    body: input,
  });
}

export async function rollbackAdminTemplate(
  id: string,
  version: number,
  changeSummary?: string,
): Promise<{ published: AdminTemplateVersion }> {
  return request<{ published: AdminTemplateVersion }>(`/v1/admin/templates/${id}/rollback`, {
    method: "POST",
    body: { version, changeSummary },
  });
}

export async function unpublishAdminTemplate(id: string, reason?: string) {
  return request<AdminTemplateSummary>(`/v1/admin/templates/${id}/unpublish`, {
    method: "POST",
    body: reason ? { reason } : {},
  });
}

export async function archiveAdminTemplate(id: string) {
  return request<AdminTemplateSummary>(`/v1/admin/templates/${id}/archive`, {
    method: "POST",
  });
}

export async function restoreAdminTemplate(id: string) {
  return request<AdminTemplateSummary>(`/v1/admin/templates/${id}/restore`, {
    method: "POST",
  });
}

export async function deleteAdminTemplate(id: string) {
  return request<{ deleted: boolean; archived: boolean }>(`/v1/admin/templates/${id}`, {
    method: "DELETE",
  });
}

export async function bulkAdminTemplates(
  ids: string[],
  action: "archive" | "unpublish" | "restore",
) {
  return request<{ updated: number; ids: string[] }>("/v1/admin/templates/bulk", {
    method: "POST",
    body: { ids, action },
  });
}

export async function duplicateAdminTemplate(
  id: string,
  input: {
    name: string;
    slug?: string;
    titleFrom?: string;
    titleTo?: string;
    place?: string;
    accentColor?: string;
    seriesId?: string;
  },
) {
  return hydrateTemplate(
    await request<AdminTemplateDetail>(`/v1/admin/templates/${id}/duplicate`, {
      method: "POST",
      body: input,
    }),
  );
}

export interface TemplatePreviewResult {
  document: PhotoBookDocument;
  warnings: Array<{ code: string; message: string }>;
  stats: {
    photoCount: number;
    used: number;
    unused: number;
    duplicatedSpreads: number;
    removedSpreads: number;
  };
}

export async function previewAdminTemplate(
  id: string,
  input: {
    photoCount: 12 | 20 | 40 | 100;
    orientation?: "mixed" | "portrait" | "landscape";
    document?: PhotoBookDocument;
  },
): Promise<TemplatePreviewResult> {
  const result = await request<TemplatePreviewResult>(`/v1/admin/templates/${id}/preview`, {
    method: "POST",
    body: input,
  });
  return { ...result, document: migrateDocument(result.document) };
}

export async function fetchAdminProjects(query: { q?: string } = {}) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return request<{ items: AdminProject[] }>(`/v1/admin/projects${suffix}`);
}

export async function recordStaffProjectAccess(id: string) {
  return request<{ projectId: string; editorUrl: string }>(`/v1/admin/projects/${id}/access`, {
    method: "POST",
  });
}
