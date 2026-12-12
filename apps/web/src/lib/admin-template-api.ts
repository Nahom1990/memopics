import { migrateDocument, type PhotoBookDocument } from "@photobook/document";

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
}

export interface AdminTemplateSummary {
  id: string;
  key: string;
  slug: string;
  name: string;
  description: string | null;
  coverImageUrl: string;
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

export interface TemplateAsset {
  id: string;
  name: string;
  kind: "sticker" | "background" | "sample_photo" | "logo" | "font";
  url: string;
  mimeType: string;
  sizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  licence: string;
  licenceUrl: string | null;
  attribution: string | null;
  tags: unknown[];
  publicUse: boolean;
  sanitised: boolean;
  metadata: Record<string, unknown>;
  usageCount: number;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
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

function hydrateTemplate(detail: AdminTemplateDetail): AdminTemplateDetail {
  return {
    ...detail,
    draft: detail.draft
      ? { ...detail.draft, document: migrateDocument(detail.draft.document) }
      : null,
    published: detail.published
      ? { ...detail.published, document: migrateDocument(detail.published.document) }
      : null,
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
): Promise<AdminTemplateVersionDocument> {
  const result = await request<{ draft: AdminTemplateVersionDocument }>(
    `/v1/admin/templates/${id}/draft`,
    { method: "PUT", body: { document } },
  );
  return { ...result.draft, document: migrateDocument(result.draft.document) };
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

export async function sanitiseAdminSvg(svg: string) {
  return request<{ svg: string; removed: string[] }>("/v1/admin/assets/sanitise-svg", {
    method: "POST",
    body: { svg },
  });
}

export async function deleteAdminAsset(id: string) {
  return request<{ archived: boolean; usageCount: number }>(`/v1/admin/assets/${id}`, {
    method: "DELETE",
  });
}

export async function fetchAdminAssets(query: { kind?: string; q?: string } = {}) {
  const params = new URLSearchParams();
  if (query.kind) params.set("kind", query.kind);
  if (query.q) params.set("q", query.q);
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return request<{ items: TemplateAsset[] }>(`/v1/admin/assets${suffix}`);
}

export async function createAdminAsset(input: {
  name: string;
  kind: TemplateAsset["kind"];
  url: string;
  mimeType: string;
  licence: string;
  licenceUrl?: string | null;
  attribution?: string | null;
  tags?: string[];
}) {
  return request<TemplateAsset>("/v1/admin/assets", { method: "POST", body: input });
}

export async function updateAdminAsset(
  id: string,
  input: Partial<Pick<TemplateAsset, "name" | "url" | "mimeType" | "licence" | "isActive">> & {
    licenceUrl?: string | null;
    attribution?: string | null;
    tags?: string[];
  },
) {
  return request<TemplateAsset>(`/v1/admin/assets/${id}`, { method: "PATCH", body: input });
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
