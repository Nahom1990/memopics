import { migrateDocument, type DocumentPatch, type PhotoBookDocument } from "@photobook/document";
import {
  applyPrintSettings,
  type BindingKey,
  type CoverKey,
  type ProductConfig,
  type PrintSettings,
  type SizeKey,
} from "@photobook/projects";

import { publicEnv } from "@/env.public";

import { browserApi } from "./api-client";

export interface PhotoWarning {
  code: string;
  message: string;
}

export interface ProjectPhoto {
  id: string;
  state: "uploading" | "processing" | "ready" | "warning" | "failed";
  filename: string;
  width: number | null;
  height: number | null;
  warnings: PhotoWarning[];
  failureReason: string | null;
  thumbUrl: string | null;
  previewUrl: string | null;
  createdAt: string;
  capturedAt: string | null;
  blurScore: number | null;
  dpi: Record<string, { dpi: number; status: string }>;
  /** Template-mode samples map back to a licensed asset-library record. */
  templateAssetId?: string | null;
}

export interface ProjectSummary {
  id: string;
  title: string;
  status: "draft" | "archived";
  template: {
    id: string;
    slug: string;
    name: string;
    coverImageUrl: string;
  } | null;
  productConfig: ProductConfig | null;
  photoCount: number;
  readyCount: number;
  warningCount: number;
  failedCount: number;
  lastEditedAt: string;
  createdAt: string;
  thumbnailUrl: string | null;
  autoFill: boolean;
  ownerEmail: string | null;
  staffLocked: boolean;
  orderLocked?: boolean;
  orderCode?: string | null;
  duplicateState?: "ready" | "duplicating" | "failed";
  duplicateProgress?: number;
  duplicateTotal?: number;
  duplicateError?: string | null;
  duplicateSourceProjectId?: string | null;
}

export interface ProjectDetail extends ProjectSummary {
  photos: ProjectPhoto[];
  staffMode: boolean;
  lastStaffEdit: {
    email: string;
    role: string;
    at: string;
    summary: string;
  } | null;
  activity: Array<{
    id: string;
    type: string;
    summary: string;
    actorEmail: string | null;
    actorRole: string | null;
    createdAt: string;
  }>;
}

export interface UploadSessionSummary {
  uploadId: string;
  photoId: string;
  filename: string;
  sizeBytes: number;
  partSizeBytes: number;
  totalParts: number;
  expiresAt: string;
  uploadedParts: number[];
}

export interface UploadedPart {
  partNumber: number;
  sizeBytes: number;
  url: string;
}

export interface UploadInit {
  uploadId: string;
  photoId: string;
  key: string;
  partSizeBytes: number;
  totalParts: number;
  expiresAt: string;
  parts: UploadedPart[];
}

interface Problem {
  title?: string;
  detail?: string;
  errors?: Array<{ path: string; message: string }>;
}

export function problemMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const problem = error as Problem;
    const detail = problem.detail ?? problem.errors?.[0]?.message ?? problem.title;
    if (detail) return detail;
  }
  return fallback;
}

export async function createProject(input: {
  templateSlug: string;
  title?: string;
  config: ProductConfig;
  idempotencyKey: string;
}): Promise<ProjectDetail> {
  const { data, error, response } = await browserApi.POST("/v1/projects", {
    headers: { "idempotency-key": input.idempotencyKey },
    body: {
      templateSlug: input.templateSlug,
      ...(input.title ? { title: input.title } : {}),
      config: input.config as never,
    },
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not start this project. Please try again."));
  }
  return data as ProjectDetail;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const { data, error, response } = await browserApi.GET("/v1/projects");
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not load your projects."));
  }
  return data.items as ProjectSummary[];
}

export async function setProjectAutoFill(
  projectId: string,
  autoFill: boolean,
): Promise<ProjectDetail> {
  const response = await fetch(apiUrl(`/v1/projects/${projectId}`), {
    method: "PATCH",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ autoFill }),
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as Problem | null;
    throw new Error(problemMessage(problem, "We could not update the fill setting."));
  }
  return (await response.json()) as ProjectDetail;
}

export async function fetchProject(projectId: string): Promise<ProjectDetail> {
  const { data, error, response } = await browserApi.GET("/v1/projects/{id}", {
    params: { path: { id: projectId } },
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not load this project."));
  }
  return data as ProjectDetail;
}

export interface SavedDocument {
  document: PhotoBookDocument;
  revision: number;
  updatedAt: string;
}

export class DocumentConflictError extends Error {
  readonly currentRevision: number;
  readonly remote: SavedDocument | null;

  constructor(currentRevision: number, remote: SavedDocument | null) {
    super("This document changed in another tab or device.");
    this.name = "DocumentConflictError";
    this.currentRevision = currentRevision;
    this.remote = remote;
  }
}

function apiUrl(path: string): string {
  return `${publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "")}${path}`;
}

async function readDocumentResponse(response: Response): Promise<SavedDocument> {
  const body = (await response.json()) as {
    document?: unknown;
    revision?: number;
    updatedAt?: string;
  };
  if (!body.document || typeof body.revision !== "number") {
    throw new Error("The server returned an incomplete document.");
  }
  return {
    document: migrateDocument(body.document),
    revision: body.revision,
    updatedAt: body.updatedAt ?? new Date().toISOString(),
  };
}

export async function fetchDocument(projectId: string): Promise<SavedDocument | null> {
  const response = await fetch(apiUrl(`/v1/projects/${projectId}/document`), {
    credentials: "include",
    headers: { accept: "application/json" },
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as Problem | null;
    throw new Error(problemMessage(problem, "We could not load the saved design."));
  }
  return readDocumentResponse(response);
}

export async function saveDocument(input: {
  projectId: string;
  document: PhotoBookDocument;
  baseRevision: number;
  patches?: DocumentPatch[];
}): Promise<SavedDocument> {
  const usePatches = Boolean(input.patches && input.patches.length > 0);
  const response = await fetch(apiUrl(`/v1/projects/${input.projectId}/document`), {
    method: usePatches ? "PATCH" : "PUT",
    credentials: "include",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "if-match": String(input.baseRevision),
    },
    body: JSON.stringify(usePatches ? { patches: input.patches } : { document: input.document }),
  });
  if (response.status === 409) {
    const body = (await response.json().catch(() => null)) as
      (Problem & { currentRevision?: number; document?: unknown }) | null;
    const remote = body?.document
      ? {
          document: migrateDocument(body.document),
          revision: body.currentRevision ?? 0,
          updatedAt: new Date().toISOString(),
        }
      : null;
    throw new DocumentConflictError(body?.currentRevision ?? 0, remote);
  }
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as Problem | null;
    throw new Error(problemMessage(problem, "We could not save this design."));
  }
  return readDocumentResponse(response);
}

export interface ProjectSizeOption {
  sizeKey: string;
  label: string;
  orientation: "portrait" | "landscape" | "square";
  trimWidthMm: number;
  trimHeightMm: number;
  current: boolean;
  available: boolean;
  offered: boolean;
  reason: string | null;
}

export interface ProjectSizeOptions {
  projectId: string;
  baseSizeId: string;
  currentSize: string;
  binding: string;
  coverType: string;
  pageCount: number;
  options: ProjectSizeOption[];
}

export interface ProjectSizeChangeContext {
  projectId: string;
  targetSize: string;
  currentSize: string;
  baseSizeId: string;
  sourceVariantDocument: PhotoBookDocument | null;
  targetVariantDocument: PhotoBookDocument | null;
  targetVariantFlaggedPageKeys: string[];
}

export interface SizeChangePayload {
  fromSize: string;
  toSize: string;
  fromLabel: string;
  toLabel: string;
  mode: "template-variant" | "geometric";
  tier: string | null;
  mappedTemplateElements: number;
  mappedCustomerElements: number;
  flaggedPages: number;
  flaggedPageKeys: string[];
  revision: number;
  adaptation: {
    status: "adapted" | "rejected";
    tier: "uniform" | "constraint" | "relayout" | null;
    quality: {
      score: number;
      label: "excellent" | "good" | "fair" | "poor";
      errors: number;
      warnings: number;
      info: number;
    };
    issueCount: number;
    issues: Array<{
      code: string;
      severity: string;
      message: string;
      path: string;
      elementId?: string;
      spreadId?: string;
    }>;
  };
}

export interface ProjectSizeChangeResult {
  saved: SavedDocument;
  project: ProjectDetail;
  sizeChange: SizeChangePayload;
}

export class SizeChangeConflictError extends Error {
  readonly currentRevision: number;
  readonly remote: SavedDocument | null;

  constructor(currentRevision: number, remote: SavedDocument | null) {
    super("The book changed in another tab or device. Reload before changing size.");
    this.name = "SizeChangeConflictError";
    this.currentRevision = currentRevision;
    this.remote = remote;
  }
}

export async function fetchProjectSizeOptions(projectId: string): Promise<ProjectSizeOptions> {
  const response = await fetch(apiUrl(`/v1/projects/${projectId}/size-change/options`), {
    credentials: "include",
    headers: { accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as Problem | null;
    throw new Error(problemMessage(problem, "We could not load the available book sizes."));
  }
  return (await response.json()) as ProjectSizeOptions;
}

export async function fetchProjectSizeChangeContext(
  projectId: string,
  size: string,
): Promise<ProjectSizeChangeContext> {
  const response = await fetch(
    apiUrl(`/v1/projects/${projectId}/size-change/context?size=${encodeURIComponent(size)}`),
    {
      credentials: "include",
      headers: { accept: "application/json" },
      cache: "no-store",
    },
  );
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as Problem | null;
    throw new Error(problemMessage(problem, "We could not prepare the size change."));
  }
  const body = (await response.json()) as ProjectSizeChangeContext & {
    sourceVariantDocument?: unknown;
    targetVariantDocument?: unknown;
  };
  return {
    ...body,
    sourceVariantDocument: body.sourceVariantDocument
      ? migrateDocument(body.sourceVariantDocument)
      : null,
    targetVariantDocument: body.targetVariantDocument
      ? migrateDocument(body.targetVariantDocument)
      : null,
  };
}

export async function changeProjectSize(
  projectId: string,
  input: {
    config: ProductConfig;
    document?: PhotoBookDocument;
    baseRevision?: number;
  },
): Promise<ProjectSizeChangeResult> {
  const response = await fetch(apiUrl(`/v1/projects/${projectId}/size-change`), {
    method: "POST",
    credentials: "include",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      ...(input.baseRevision !== undefined ? { "if-match": String(input.baseRevision) } : {}),
    },
    body: JSON.stringify({
      config: input.config,
      ...(input.document ? { document: input.document } : {}),
      ...(input.baseRevision !== undefined ? { baseRevision: input.baseRevision } : {}),
    }),
  });
  if (response.status === 409) {
    const body = (await response.json().catch(() => null)) as
      (Problem & { currentRevision?: number; document?: unknown }) | null;
    const remote = body?.document
      ? {
          document: migrateDocument(body.document),
          revision: body.currentRevision ?? 0,
          updatedAt: new Date().toISOString(),
        }
      : null;
    if (body?.currentRevision !== undefined) {
      throw new SizeChangeConflictError(body.currentRevision, remote);
    }
  }
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as Problem | null;
    throw new Error(problemMessage(problem, "We could not change the book size."));
  }
  const body = (await response.json()) as {
    document?: unknown;
    revision?: number;
    updatedAt?: string;
    project?: ProjectDetail;
    sizeChange?: SizeChangePayload;
  };
  if (!body.document || typeof body.revision !== "number" || !body.project || !body.sizeChange) {
    throw new Error("The server returned an incomplete size change.");
  }
  return {
    saved: {
      document: migrateDocument(body.document),
      revision: body.revision,
      updatedAt: body.updatedAt ?? new Date().toISOString(),
    },
    project: body.project,
    sizeChange: body.sizeChange,
  };
}

export async function fetchProjectPhotos(projectId: string): Promise<ProjectPhoto[]> {
  const { data, error, response } = await browserApi.GET("/v1/projects/{id}/photos", {
    params: { path: { id: projectId } },
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not load the photos."));
  }
  return data.items as ProjectPhoto[];
}

export async function retryProjectDuplication(projectId: string): Promise<void> {
  const { error, response } = await browserApi.POST("/v1/projects/{id}/duplicate/retry", {
    params: { path: { id: projectId } },
  });
  if (!response.ok) {
    throw new Error(problemMessage(error, "We could not retry duplicating this project."));
  }
}

export async function deleteProject(projectId: string): Promise<void> {
  const { error, response } = await browserApi.DELETE("/v1/projects/{id}", {
    params: { path: { id: projectId } },
  });
  if (!response.ok) {
    throw new Error(problemMessage(error, "We could not delete this project."));
  }
}

export async function deletePhoto(photoId: string): Promise<void> {
  const { error, response } = await browserApi.DELETE("/v1/photos/{id}", {
    params: { path: { id: photoId } },
  });
  if (!response.ok) {
    throw new Error(problemMessage(error, "We could not remove this photo."));
  }
}

export async function retryPhoto(photoId: string): Promise<ProjectPhoto> {
  const { data, error, response } = await browserApi.POST("/v1/photos/{id}/retry", {
    params: { path: { id: photoId } },
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not retry this photo."));
  }
  return data.photo as ProjectPhoto;
}

export async function initUpload(input: {
  projectId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  idempotencyKey: string;
}): Promise<UploadInit> {
  const { data, error, response } = await browserApi.POST("/v1/projects/{id}/uploads", {
    params: { path: { id: input.projectId } },
    headers: { "idempotency-key": input.idempotencyKey },
    body: {
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
    },
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not start this upload."));
  }
  return data as UploadInit;
}

export async function listIncompleteUploads(projectId: string): Promise<UploadSessionSummary[]> {
  const { data, error, response } = await browserApi.GET("/v1/projects/{id}/uploads", {
    params: { path: { id: projectId } },
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not check for unfinished uploads."));
  }
  return data.items as UploadSessionSummary[];
}

export async function signUploadParts(input: {
  projectId: string;
  uploadId: string;
  partNumbers: number[];
}): Promise<{ parts: UploadedPart[]; uploadedParts: number[] }> {
  const { data, error, response } = await browserApi.POST(
    "/v1/projects/{id}/uploads/{uploadId}/parts",
    {
      params: { path: { id: input.projectId, uploadId: input.uploadId } },
      body: { partNumbers: input.partNumbers },
    },
  );
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "The upload could not be resumed."));
  }
  return data as { parts: UploadedPart[]; uploadedParts: number[] };
}

export async function completeUpload(input: {
  projectId: string;
  uploadId: string;
  parts: Array<{ partNumber: number; etag: string }>;
}): Promise<ProjectPhoto> {
  const { data, error, response } = await browserApi.POST(
    "/v1/projects/{id}/uploads/{uploadId}/complete",
    {
      params: { path: { id: input.projectId, uploadId: input.uploadId } },
      body: { parts: input.parts },
    },
  );
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "The upload finished but processing could not start."));
  }
  return data.photo as ProjectPhoto;
}

export async function abortUpload(projectId: string, uploadId: string): Promise<void> {
  await browserApi.POST("/v1/projects/{id}/uploads/{uploadId}/abort", {
    params: { path: { id: projectId, uploadId } },
  });
}

export async function fetchProjectConfig(): Promise<{
  rules: unknown;
  features: Record<string, boolean>;
}> {
  const { data, error, response } = await browserApi.GET("/v1/project-config");
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not load the project options."));
  }
  return { rules: data.rules, features: data.features };
}

export const sizeLabels: Record<SizeKey, string> = {
  "20x20": "20 × 20 cm",
  "8x10": "8 × 10 in",
  a5: "A5 portrait",
  a4: "A4 portrait",
};

export const bindingLabels: Record<BindingKey, string> = {
  layflat: "Lay-flat",
  hardcover: "Classic hardcover",
  wireo: "Wire-O",
};

export const coverLabels: Record<CoverKey, string> = {
  softcover: "Soft cover",
  "photo-wrap": "Printed photo wrap",
  linen: "Linen with window",
};

export interface PreflightIssue {
  id: string;
  code: string;
  severity: "critical" | "warning" | "info";
  message: string;
  remedy: string;
  path: string;
  spreadId?: string;
  pageIndex?: number;
  elementId?: string;
  photoId?: string;
  fixable: boolean;
  meta?: Record<string, string | number | boolean>;
}

export interface PreflightResult {
  issues: PreflightIssue[];
  summary: { critical: number; warning: number; info: number; total: number };
  gate: {
    allowed: boolean;
    requiresConfirmation: boolean;
    blockers: string[];
    warnings: string[];
  };
}

/** Loads persisted admin print settings and applies them to shared rules. */
export async function loadPrintSettings(): Promise<PrintSettings> {
  const response = await fetch("/api/print-settings", { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load print settings.");
  return applyPrintSettings(await response.json());
}

/** Runs the same pure pre-flight engine the server exposes. */
export async function runPreflight(
  projectId: string,
  document?: PhotoBookDocument,
): Promise<PreflightResult> {
  const { data, error, response } = await browserApi.POST("/v1/projects/{id}/preflight", {
    params: { path: { id: projectId } },
    body: document ? { document } : {},
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not check the book for print issues."));
  }
  return data as PreflightResult;
}

export interface ShareLink {
  id: string;
  tokenPrefix: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  url?: string;
  token?: string;
}

export async function listShareLinks(
  projectId: string,
): Promise<{ items: ShareLink[]; enabled: boolean }> {
  const { data, error, response } = await browserApi.GET("/v1/projects/{id}/share", {
    params: { path: { id: projectId } },
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not load the share links."));
  }
  return data as { items: ShareLink[]; enabled: boolean };
}

export async function createShareLink(
  projectId: string,
  expiresInDays?: number,
): Promise<ShareLink> {
  const { data, error, response } = await browserApi.POST("/v1/projects/{id}/share", {
    params: { path: { id: projectId } },
    body: expiresInDays ? { expiresInDays } : {},
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not create a share link."));
  }
  return data as ShareLink;
}

export async function revokeShareLink(projectId: string, shareId: string): Promise<void> {
  const { error, response } = await browserApi.DELETE("/v1/projects/{id}/share/{shareId}", {
    params: { path: { id: projectId, shareId } },
  });
  if (!response.ok) {
    throw new Error(problemMessage(error, "We could not revoke that share link."));
  }
}

export type ProductEventName =
  | "layout_rating"
  | "preview_opened"
  | "preflight_shown"
  | "preflight_fixed"
  | "adjustment_used"
  | "share_link_created"
  | "size_changed";

export interface ProductEventProperties {
  rating?: "useful" | "not_useful";
  presetId?: string;
  scope?: "photo" | "page" | "all";
  severity?: "critical" | "warning" | "info";
  issueCode?: string;
  fixed?: boolean;
  pageCount?: number;
  durationMs?: number;
  fromSize?: string;
  toSize?: string;
  mode?: "template-variant" | "geometric";
  tier?: string | null;
  flaggedPages?: number;
  revision?: number;
}

/** Fire-and-forget first-party event. Never blocks the editor. */
export function recordEvent(
  projectId: string,
  name: ProductEventName,
  properties: ProductEventProperties = {},
): void {
  void browserApi
    .POST("/v1/projects/{id}/events", {
      params: { path: { id: projectId } },
      body: { name, properties },
    })
    .catch(() => undefined);
}

export async function deleteProjectEvents(projectId: string): Promise<number> {
  const { data, error, response } = await browserApi.DELETE("/v1/projects/{id}/events", {
    params: { path: { id: projectId } },
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not delete the usage history."));
  }
  return (data as { deleted: number }).deleted;
}

export interface PublicShare {
  title: string;
  expiresAt: string;
  document: PhotoBookDocument;
  photos: Array<{ id: string; url: string; width: number | null; height: number | null }>;
}

export async function fetchPublicShare(token: string): Promise<PublicShare> {
  const response = await fetch(apiUrl(`/v1/share/${encodeURIComponent(token)}`), {
    headers: { accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as Problem | null;
    throw new Error(problemMessage(problem, "This share link is no longer available."));
  }
  const body = (await response.json()) as PublicShare;
  return { ...body, document: migrateDocument(body.document) };
}

export interface SavedDocumentVersion {
  revision: number;
  createdAt: string;
  actorEmail: string | null;
  actorRole: string | null;
  label: string;
}

export async function listDocumentVersions(projectId: string): Promise<SavedDocumentVersion[]> {
  const { data, error, response } = await browserApi.GET("/v1/projects/{id}/versions", {
    params: { path: { id: projectId } },
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not load saved versions."));
  }
  return (data as { items: SavedDocumentVersion[] }).items;
}

export async function restoreDocumentVersion(
  projectId: string,
  revision: number,
): Promise<SavedDocument> {
  const { data, error, response } = await browserApi.POST("/v1/projects/{id}/restore", {
    params: { path: { id: projectId } },
    body: { revision },
  });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not restore that version."));
  }
  return {
    document: migrateDocument(data.document),
    revision: data.revision,
    updatedAt: data.updatedAt,
  };
}

export async function setProjectStaffLock(
  projectId: string,
  locked: boolean,
): Promise<{ locked: boolean; lockedAt: string | null }> {
  const { data, error, response } = locked
    ? await browserApi.POST("/v1/projects/{id}/staff-lock", {
        params: { path: { id: projectId } },
      })
    : await browserApi.DELETE("/v1/projects/{id}/staff-lock", {
        params: { path: { id: projectId } },
      });
  if (!response.ok || !data) {
    throw new Error(problemMessage(error, "We could not change the review lock."));
  }
  return data as { locked: boolean; lockedAt: string | null };
}
