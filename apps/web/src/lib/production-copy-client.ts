import { migrateDocument, type PhotoBookDocument } from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";

import { adminOrderRequest } from "./admin-orders-client";
import type { ProjectDetail, ProjectPhoto, SavedDocument } from "./project-client";

export interface SnapshotPhotoDto {
  id: string;
  url: string | null;
  unavailable: boolean;
  width: number | null;
  height: number | null;
  dpi?: Record<string, unknown>;
  capturedAt?: string | null;
  blurScore?: number | null;
  warnings?: Array<{ code: string; message: string }>;
}

export interface ProductionCopyRevisionDto {
  revision: number;
  actorUserId: string | null;
  note: string;
  createdAt: string;
}

export interface ProductionCopyDto {
  id: string;
  revision: number;
  status: string;
  document: Record<string, unknown>;
  createdAt?: string | undefined;
  updatedAt: string;
  revisions?: ProductionCopyRevisionDto[];
}

export interface ProductionCopyData {
  orderId: string;
  orderCode: string;
  projectId: string | null;
  projectTitle: string;
  productConfig: Record<string, unknown> | null;
  customerRevision: string;
  customerDocument: Record<string, unknown>;
  customerPhotos: SnapshotPhotoDto[];
  productionCopy: ProductionCopyDto | null;
  role: "admin" | "designer";
}

interface ProductionCopyResponse {
  orderId?: string;
  orderCode?: string;
  projectId?: string | null;
  projectTitle?: string;
  productConfig?: Record<string, unknown> | null;
  customerRevision?: string;
  customerDocument?: Record<string, unknown>;
  customerPhotos?: SnapshotPhotoDto[];
  productionCopy?: ProductionCopyDto | null;
  role?: "admin" | "designer";
}

export class ProductionCopyConflictError extends Error {
  readonly currentRevision: number;
  readonly remote: SavedDocument | null;

  constructor(currentRevision: number, remote: SavedDocument | null) {
    super("This production copy changed elsewhere.");
    this.name = "ProductionCopyConflictError";
    this.currentRevision = currentRevision;
    this.remote = remote;
  }
}

function normalizeData(raw: ProductionCopyResponse, orderId: string): ProductionCopyData {
  const copy = raw.productionCopy ?? null;
  return {
    orderId: raw.orderId ?? orderId,
    orderCode: raw.orderCode ?? "",
    projectId: raw.projectId ?? null,
    projectTitle: raw.projectTitle ?? "Untitled book",
    productConfig: raw.productConfig ?? null,
    customerRevision: raw.customerRevision ?? new Date().toISOString(),
    customerDocument: raw.customerDocument ?? {},
    customerPhotos: Array.isArray(raw.customerPhotos) ? raw.customerPhotos : [],
    productionCopy: copy
      ? {
          id: copy.id,
          revision: copy.revision,
          status: copy.status,
          document: copy.document,
          createdAt: copy.createdAt,
          updatedAt: copy.updatedAt,
          revisions: Array.isArray(copy.revisions) ? copy.revisions : [],
        }
      : null,
    role: raw.role === "designer" ? "designer" : "admin",
  };
}

export async function loadProductionCopyData(orderId: string): Promise<ProductionCopyData> {
  const result = await adminOrderRequest<ProductionCopyResponse>(
    `/v1/admin/orders/${orderId}/production-copy`,
  );
  if (!result.ok || !result.data) {
    throw new Error(result.detail ?? "Could not load the production copy.");
  }
  return normalizeData(result.data, orderId);
}

export async function createProductionCopyRemote(orderId: string): Promise<ProductionCopyDto> {
  const result = await adminOrderRequest<{ productionCopy?: ProductionCopyDto }>(
    `/v1/admin/orders/${orderId}/production-copy`,
    { method: "POST", body: "{}" },
  );
  if (!result.ok || !result.data?.productionCopy) {
    throw new Error(result.detail ?? "Could not create the production copy.");
  }
  return result.data.productionCopy;
}

export async function resetProductionCopyRemote(orderId: string, reason: string): Promise<void> {
  const result = await adminOrderRequest<{ productionCopy?: ProductionCopyDto }>(
    `/v1/admin/orders/${orderId}/production-copy/reset`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );
  if (!result.ok) {
    throw new Error(result.detail ?? "Could not reset the production copy.");
  }
}

export async function saveProductionCopy(input: {
  orderId: string;
  document: PhotoBookDocument;
  revision: number;
  note?: string;
}): Promise<SavedDocument> {
  const result = await adminOrderRequest<{ productionCopy?: ProductionCopyDto }>(
    `/v1/admin/orders/${input.orderId}/production-copy`,
    {
      method: "PUT",
      body: JSON.stringify({
        document: input.document,
        revision: input.revision,
        note: input.note ?? "Edited in production canvas",
      }),
    },
  );
  if (result.status === 409) {
    try {
      const latest = await loadProductionCopyData(input.orderId);
      if (!latest.productionCopy) {
        throw new Error(
          "This production copy was reset or removed elsewhere. Reload the production page.",
        );
      }
      const remoteDocument = migrateDocument(latest.productionCopy.document);
      remoteDocument.revision = latest.productionCopy.revision;
      throw new ProductionCopyConflictError(latest.productionCopy.revision, {
        document: remoteDocument,
        revision: latest.productionCopy.revision,
        updatedAt: latest.productionCopy.updatedAt,
      });
    } catch (cause) {
      if (cause instanceof ProductionCopyConflictError) throw cause;
      if (cause instanceof Error && cause.message.includes("reset or removed")) throw cause;
      throw new ProductionCopyConflictError(input.revision, null);
    }
  }
  if (!result.ok || !result.data?.productionCopy) {
    throw new Error(result.detail ?? "Could not save the production copy.");
  }
  const copy = result.data.productionCopy;
  const document = migrateDocument(copy.document);
  document.revision = copy.revision;
  return {
    document,
    revision: copy.revision,
    updatedAt: copy.updatedAt,
  };
}

export function productionDocument(data: ProductionCopyData): SavedDocument | null {
  if (!data.productionCopy) return null;
  const document = migrateDocument(data.productionCopy.document);
  document.revision = data.productionCopy.revision;
  return {
    document,
    revision: data.productionCopy.revision,
    updatedAt: data.productionCopy.updatedAt,
  };
}

function parseDpi(value: unknown): ProjectPhoto["dpi"] {
  if (!value || typeof value !== "object") return {};
  const output: ProjectPhoto["dpi"] = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object") continue;
    const dpi = (entry as { dpi?: unknown }).dpi;
    const status = (entry as { status?: unknown }).status;
    if (typeof dpi === "number" && Number.isFinite(dpi)) {
      output[key] = { dpi, status: typeof status === "string" ? status : "good" };
    }
  }
  return output;
}

function resolveConfig(data: ProductionCopyData, document: PhotoBookDocument): ProductConfig {
  const raw = data.productConfig;
  if (
    raw &&
    typeof raw.size === "string" &&
    typeof raw.binding === "string" &&
    typeof raw.cover === "string" &&
    typeof raw.pageCount === "number"
  ) {
    return {
      size: raw.size as ProductConfig["size"],
      binding: raw.binding as ProductConfig["binding"],
      cover: raw.cover as ProductConfig["cover"],
      pageCount: raw.pageCount,
    };
  }
  return {
    size: document.product.size,
    binding: document.product.binding,
    cover: document.product.coverType,
    pageCount: document.product.pageCount,
  };
}

export function productionProject(data: ProductionCopyData): ProjectDetail {
  const copy = data.productionCopy;
  if (!copy) throw new Error("No active production copy.");
  const document = migrateDocument(copy.document);
  const photos: ProjectPhoto[] = data.customerPhotos.map((photo, index) => {
    const available = Boolean(photo.url) && !photo.unavailable;
    return {
      id: photo.id,
      state: available ? "ready" : "failed",
      filename: `Snapshot photo ${index + 1}`,
      width: photo.width,
      height: photo.height,
      warnings: Array.isArray(photo.warnings) ? photo.warnings : [],
      failureReason: available ? null : "Photo no longer available",
      thumbUrl: photo.url,
      previewUrl: photo.url,
      createdAt: data.customerRevision,
      capturedAt: photo.capturedAt ?? null,
      blurScore: photo.blurScore ?? null,
      dpi: parseDpi(photo.dpi),
    };
  });
  return {
    id: `production:${data.orderId}`,
    title: `Production copy · ${data.orderCode}`,
    status: "draft",
    template: null,
    productConfig: resolveConfig(data, document),
    photoCount: photos.length,
    readyCount: photos.filter((photo) => photo.state === "ready").length,
    warningCount: photos.filter((photo) => photo.state === "warning").length,
    failedCount: photos.filter((photo) => photo.state === "failed").length,
    lastEditedAt: copy.updatedAt,
    createdAt: data.customerRevision,
    thumbnailUrl: null,
    autoFill: false,
    ownerEmail: null,
    staffLocked: false,
    orderLocked: false,
    orderCode: data.orderCode,
    staffMode: false,
    lastStaffEdit: null,
    activity: [],
    photos,
  };
}
