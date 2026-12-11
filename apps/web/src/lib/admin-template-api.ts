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
  status: "draft" | "published" | "archived";
  isCustom: boolean;
  sortOrder: number;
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

export async function fetchAdminTemplates(query: { q?: string; status?: string } = {}) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return request<{ items: AdminTemplateSummary[] }>(`/v1/admin/templates${suffix}`);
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
    status?: "draft" | "published" | "archived";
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
