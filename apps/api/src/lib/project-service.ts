import {
  ensureTemplateOriginIds,
  fillTemplateDocument,
  migrateDocument,
  migrateTemplateVariants,
  templateVariantIsOffered,
  type TemplateVariants,
} from "@photobook/document";
import { defaultProductConfig, productConfigSchema, type ProductConfig } from "@photobook/projects";
import type { Database, Photo, Project, ProjectProductConfig, Template } from "@photobook/db";
import {
  auditLog,
  documentVersions,
  documents,
  guestSessions,
  orders,
  photoDerivatives,
  photos,
  projectActivity,
  projectProductConfigs,
  projects,
  templates,
  templateVersions,
  users,
} from "@photobook/db/schema";
import { and, asc, count, desc, eq, isNull, or, sum } from "drizzle-orm";
import { basename } from "node:path";

import { HttpError } from "./http";
import { assertProductConfigOfferable, loadPrintOfferState } from "./print-offers";
import { bucketForDerivatives, bucketForOriginals, requireStorage } from "./storage";

export interface OwnerRef {
  userId: string | null;
  guestSessionId: string | null;
}

export interface ProjectRow {
  project: Project;
  template: Template | null;
  config: ProjectProductConfig | null;
  guestUserId: string | null;
  ownerEmail: string | null;
  orderCode?: string | null;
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
  orderLocked: boolean;
  orderCode: string | null;
  duplicateState: "ready" | "duplicating" | "failed";
  duplicateProgress: number;
  duplicateTotal: number;
  duplicateError: string | null;
  duplicateSourceProjectId: string | null;
}

export interface PhotoWarning {
  code: string;
  message: string;
}

export interface PhotoSummary {
  id: string;
  state: Photo["state"];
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
  dpi: Record<string, unknown>;
}

export interface ProjectDetail extends ProjectSummary {
  photos: PhotoSummary[];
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

export function ownerForSession(session: {
  kind: "user" | "guest" | "anonymous";
  userId?: string;
  guestSessionId?: string;
}): OwnerRef {
  if (session.kind === "user" && session.userId) {
    return { userId: session.userId, guestSessionId: null };
  }
  if (session.kind === "guest" && session.guestSessionId) {
    return { userId: null, guestSessionId: session.guestSessionId };
  }
  throw new HttpError(401, "Create or sign in to a session before starting a project.");
}

export function sanitiseFilename(filename: string): string {
  const withoutControls = Array.from(basename(filename))
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint >= 32 && codePoint !== 127;
    })
    .join("");
  const name = withoutControls
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .trim()
    .slice(0, 120);
  return name.length > 0 ? name : "photo";
}

function ownerConditions(owner: OwnerRef) {
  return owner.userId
    ? or(eq(projects.userId, owner.userId), eq(guestSessions.userId, owner.userId))!
    : eq(projects.guestSessionId, owner.guestSessionId!);
}

export async function assertStorageQuota(
  db: Database,
  owner: OwnerRef,
  additionalBytes: number,
  maxBytes: number,
): Promise<void> {
  const [row] = await db
    .select({ bytes: sum(photos.originalSizeBytes) })
    .from(photos)
    .innerJoin(projects, eq(photos.projectId, projects.id))
    .leftJoin(guestSessions, eq(projects.guestSessionId, guestSessions.id))
    .where(and(ownerConditions(owner), isNull(projects.deletedAt)));

  if (Number(row?.bytes ?? 0) + additionalBytes > maxBytes) {
    throw new HttpError(413, "This project has reached its storage limit.");
  }
}

export async function loadProject(db: Database, projectId: string): Promise<ProjectRow> {
  const [row] = await db
    .select({
      project: projects,
      template: templates,
      config: projectProductConfigs,
      guestUserId: guestSessions.userId,
      ownerEmail: users.email,
      orderCode: orders.code,
    })
    .from(projects)
    .leftJoin(templates, eq(projects.templateId, templates.id))
    .leftJoin(projectProductConfigs, eq(projectProductConfigs.projectId, projects.id))
    .leftJoin(guestSessions, eq(projects.guestSessionId, guestSessions.id))
    .leftJoin(users, eq(projects.userId, users.id))
    .leftJoin(orders, eq(projects.orderLockId, orders.id))
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
    .limit(1);

  if (!row) throw new HttpError(404, "Project not found.");
  return row;
}

export function canAccessProject(
  row: ProjectRow,
  session: {
    kind: "user" | "guest" | "anonymous";
    userId?: string;
    role?: string;
    guestSessionId?: string;
  },
): boolean {
  if (session.kind === "user") {
    if (session.role === "designer" || session.role === "admin") return true;
    return row.project.userId === session.userId || row.guestUserId === session.userId;
  }
  if (session.kind === "guest") {
    return row.project.guestSessionId === session.guestSessionId;
  }
  return false;
}

export function requireProjectAccess(
  row: ProjectRow,
  session: {
    kind: "user" | "guest" | "anonymous";
    userId?: string;
    role?: string;
    guestSessionId?: string;
  },
): void {
  if (!canAccessProject(row, session)) {
    throw new HttpError(404, "Project not found.");
  }
}

/** Ordered books are frozen until the order is cancelled. */
export function isProjectOrderLocked(project: { orderLockId?: string | null }): boolean {
  return Boolean(project.orderLockId);
}

export function assertProjectEditable(project: {
  orderLockId?: string | null;
  orderCode?: string | null;
}): void {
  if (isProjectOrderLocked(project)) {
    throw new HttpError(
      423,
      `This book has been ordered${project.orderCode ? ` (${project.orderCode})` : ""} and is read-only. Duplicate it to make changes.`,
      { code: "project_ordered", orderCode: project.orderCode ?? null },
    );
  }
}

export function assertLoadedProjectEditable(row: ProjectRow): void {
  assertProjectEditable({ orderLockId: row.project.orderLockId, orderCode: row.orderCode ?? null });
  if (row.project.duplicateState === "duplicating") {
    throw new HttpError(
      409,
      "This project is still being duplicated. Wait a moment and try again.",
      {
        code: "project_duplicating",
      },
    );
  }
}

/** Audits out-of-band staff access; owners and guests are not logged here. */
export async function auditStaffProjectView(
  db: Database,
  row: ProjectRow,
  session: {
    kind: "user" | "guest" | "anonymous";
    userId?: string;
    role?: string;
  },
  action:
    | "project.staff_view"
    | "document.staff_view"
    | "project.staff_lock"
    | "project.staff_unlock"
    | "project.staff_restore",
  requestId: string,
): Promise<void> {
  if (
    session.kind !== "user" ||
    (session.role !== "designer" && session.role !== "admin") ||
    row.project.userId === session.userId
  ) {
    return;
  }
  await db.insert(auditLog).values({
    actorUserId: session.userId ?? null,
    action,
    entityType: "project",
    entityId: row.project.id,
    metadata: {
      requestId,
      role: session.role,
      ownerId: row.project.userId,
      guest: Boolean(row.project.guestSessionId),
    },
  });
}

export async function createProject(
  db: Database,
  owner: OwnerRef,
  input: {
    templateSlug?: string | undefined;
    title?: string | undefined;
    config: ProductConfig;
    autoFill?: boolean | undefined;
  },
  maxProjects: number,
): Promise<string> {
  const parsed = productConfigSchema.parse(input.config);
  const offerState = await loadPrintOfferState(db);
  const offerSnapshot = assertProductConfigOfferable(
    parsed,
    offerState.rules,
    offerState.combinations,
  );

  const [{ total = 0 } = { total: 0 }] = await db
    .select({ total: count() })
    .from(projects)
    .leftJoin(guestSessions, eq(projects.guestSessionId, guestSessions.id))
    .where(and(ownerConditions(owner), isNull(projects.deletedAt)));
  if (Number(total) >= maxProjects) {
    throw new HttpError(403, "You have reached the project limit. Delete a draft to make room.");
  }

  let template: Template | undefined;
  let templateVersion:
    | {
        id: string;
        version: number;
        document: Record<string, unknown>;
        baseSizeId: string;
        variants: Record<string, unknown>;
      }
    | undefined;
  if (input.templateSlug) {
    [template] = await db
      .select()
      .from(templates)
      .where(and(eq(templates.slug, input.templateSlug), eq(templates.status, "published")))
      .limit(1);
    if (!template) throw new HttpError(400, "That template is not available.");
    [templateVersion] = await db
      .select({
        id: templateVersions.id,
        version: templateVersions.version,
        document: templateVersions.document,
        baseSizeId: templateVersions.baseSizeId,
        variants: templateVersions.variants,
      })
      .from(templateVersions)
      .where(
        and(eq(templateVersions.templateId, template.id), eq(templateVersions.status, "published")),
      )
      .orderBy(desc(templateVersions.version))
      .limit(1);
  }

  const title = (input.title?.trim() || template?.name || "My photo book").slice(0, 120);

  const projectId = await db.transaction(async (tx) => {
    const [project] = await tx
      .insert(projects)
      .values({
        userId: owner.userId,
        guestSessionId: owner.guestSessionId,
        templateId: template?.id ?? null,
        templateVersionId: templateVersion?.id ?? null,
        title,
        status: "draft",
        productConfig: parsed,
        autoFill: input.autoFill ?? true,
        lastEditedAt: new Date(),
      })
      .returning({ id: projects.id });
    if (!project) throw new HttpError(500, "Failed to create the project.");

    await tx.insert(projectProductConfigs).values({
      projectId: project.id,
      sizeKey: parsed.size,
      bindingKey: parsed.binding,
      coverKey: parsed.cover,
      pageCount: parsed.pageCount,
      sizeSnapshot: offerSnapshot.sizeSnapshot,
      productionSnapshot: offerSnapshot.productionSnapshot,
    });

    if (templateVersion) {
      const baseDocument = ensureTemplateOriginIds(migrateDocument(templateVersion.document));
      const variants: TemplateVariants = migrateTemplateVariants(templateVersion.variants);
      const baseSizeId = templateVersion.baseSizeId ?? baseDocument.product.size;
      let templateDocument = baseDocument;
      if (parsed.size !== baseSizeId) {
        const variant = variants[parsed.size];
        if (
          !variant ||
          !templateVariantIsOffered(variant, template?.offerAutoAdaptedSizes ?? false)
        ) {
          throw new HttpError(
            400,
            "This template is not available in that size yet. Choose another offered size or template.",
          );
        }
        templateDocument = ensureTemplateOriginIds(variant.document);
      }
      const started = fillTemplateDocument(templateDocument, {
        projectId: project.id,
        title,
        config: parsed,
        photos: [],
        templateVersion: templateVersion.version,
        mode: (input.autoFill ?? true) ? "auto" : "manual",
      });
      const [document] = await tx
        .insert(documents)
        .values({
          projectId: project.id,
          revision: 1,
          document: started as unknown as Record<string, unknown>,
        })
        .returning({ id: documents.id });
      if (!document) throw new HttpError(500, "Failed to apply the template.");
      await tx.insert(documentVersions).values({
        documentId: document.id,
        revision: 1,
        document: started as unknown as Record<string, unknown>,
      });
    }

    await tx.insert(auditLog).values({
      actorUserId: owner.userId,
      action: "project.create",
      entityType: "project",
      entityId: project.id,
      metadata: {
        templateSlug: input.templateSlug ?? null,
        templateVersionId: templateVersion?.id ?? null,
        templateVersion: templateVersion?.version ?? null,
      },
    });
    return project.id;
  });

  return projectId;
}

export async function updateProject(
  db: Database,
  projectId: string,
  input: {
    title?: string | undefined;
    config?: ProductConfig | undefined;
    autoFill?: boolean | undefined;
  },
): Promise<void> {
  const patch: Partial<typeof projects.$inferInsert> = { lastEditedAt: new Date() };
  if (input.autoFill !== undefined) patch.autoFill = input.autoFill;
  if (input.title !== undefined) {
    const title = input.title.trim().slice(0, 120);
    if (title.length === 0) throw new HttpError(400, "Project title cannot be empty.");
    patch.title = title;
  }

  let parsed: ProductConfig | undefined;
  let offerSnapshot:
    | { productionSnapshot: Record<string, unknown>; sizeSnapshot: Record<string, unknown> }
    | undefined;
  if (input.config) {
    parsed = productConfigSchema.parse(input.config);
    const offerState = await loadPrintOfferState(db);
    offerSnapshot = assertProductConfigOfferable(parsed, offerState.rules, offerState.combinations);
    patch.productConfig = parsed;
  }

  await db.transaction(async (tx) => {
    await tx.update(projects).set(patch).where(eq(projects.id, projectId));
    if (parsed) {
      await tx
        .update(projectProductConfigs)
        .set({
          sizeKey: parsed.size,
          bindingKey: parsed.binding,
          coverKey: parsed.cover,
          pageCount: parsed.pageCount,
          ...(offerSnapshot
            ? {
                sizeSnapshot: offerSnapshot.sizeSnapshot,
                productionSnapshot: offerSnapshot.productionSnapshot,
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(projectProductConfigs.projectId, projectId));
    }
  });
}

export async function markProjectDeleted(db: Database, projectId: string): Promise<void> {
  await db
    .update(projects)
    .set({ deletedAt: new Date(), status: "archived", lastEditedAt: new Date() })
    .where(eq(projects.id, projectId));
  await db.insert(auditLog).values({
    action: "project.delete",
    entityType: "project",
    entityId: projectId,
  });
}

export async function purgeProject(db: Database, projectId: string): Promise<void> {
  const storage = requireStorage();
  await Promise.all([
    storage.deletePrefix(bucketForDerivatives(), `derivatives/${projectId}/`),
    storage.deletePrefix(bucketForOriginals(), `originals/${projectId}/`),
  ]);
  await db.delete(projects).where(eq(projects.id, projectId));
}

async function photoCounts(db: Database, projectId: string) {
  const rows = await db
    .select({ state: photos.state, total: count() })
    .from(photos)
    .where(eq(photos.projectId, projectId))
    .groupBy(photos.state);
  const map = new Map(rows.map((row) => [row.state, Number(row.total)]));
  return {
    photoCount: [...map.values()].reduce((sum, value) => sum + value, 0),
    readyCount: map.get("ready") ?? 0,
    warningCount: map.get("warning") ?? 0,
    failedCount: map.get("failed") ?? 0,
  };
}

export async function projectSummary(db: Database, row: ProjectRow): Promise<ProjectSummary> {
  const counts = await photoCounts(db, row.project.id);
  const [first] = await db
    .select({ bucket: photoDerivatives.bucket, key: photoDerivatives.objectKey })
    .from(photoDerivatives)
    .innerJoin(photos, eq(photoDerivatives.photoId, photos.id))
    .where(and(eq(photos.projectId, row.project.id), eq(photoDerivatives.kind, "thumb")))
    .orderBy(asc(photos.createdAt))
    .limit(1);

  let thumbnailUrl: string | null = null;
  if (first) {
    try {
      thumbnailUrl = await requireStorage().signedGetUrl({
        bucket: first.bucket,
        key: first.key,
        expiresInSeconds: 300,
      });
    } catch {
      thumbnailUrl = null;
    }
  }

  return {
    id: row.project.id,
    title: row.project.title,
    status: row.project.status,
    template: row.template
      ? {
          id: row.template.id,
          slug: row.template.slug,
          name: row.template.name,
          coverImageUrl: row.template.coverImageUrl,
        }
      : null,
    productConfig: row.config
      ? {
          size: row.config.sizeKey as ProductConfig["size"],
          binding: row.config.bindingKey as ProductConfig["binding"],
          cover: row.config.coverKey as ProductConfig["cover"],
          pageCount: row.config.pageCount,
        }
      : null,
    ...counts,
    lastEditedAt: row.project.lastEditedAt.toISOString(),
    createdAt: row.project.createdAt.toISOString(),
    thumbnailUrl,
    autoFill: row.project.autoFill,
    ownerEmail: row.ownerEmail,
    staffLocked: row.project.staffLockAt !== null,
    orderLocked: row.project.orderLockId !== null,
    orderCode: row.orderCode ?? null,
    duplicateState: row.project.duplicateState as "ready" | "duplicating" | "failed",
    duplicateProgress: row.project.duplicateProgress,
    duplicateTotal: row.project.duplicateTotal,
    duplicateError: row.project.duplicateError,
    duplicateSourceProjectId: row.project.duplicateSourceProjectId,
  };
}

export async function photoSummary(db: Database, photo: Photo): Promise<PhotoSummary> {
  const derivatives = await db
    .select()
    .from(photoDerivatives)
    .where(eq(photoDerivatives.photoId, photo.id));
  const signed = new Map<string, string>();
  for (const derivative of derivatives) {
    try {
      signed.set(
        derivative.kind,
        await requireStorage().signedGetUrl({
          bucket: derivative.bucket,
          key: derivative.objectKey,
          expiresInSeconds: 300,
        }),
      );
    } catch {
      // Storage may be temporarily unavailable; the UI keeps the state visible.
    }
  }

  return {
    id: photo.id,
    state: photo.state,
    filename: photo.originalFilename,
    width: photo.width,
    height: photo.height,
    warnings: photo.warnings,
    failureReason: photo.failureReason,
    thumbUrl: signed.get("thumb") ?? null,
    previewUrl: signed.get("preview") ?? null,
    createdAt: photo.createdAt.toISOString(),
    capturedAt: photo.capturedAt?.toISOString() ?? null,
    blurScore: photo.blurScore ?? null,
    dpi: photo.dpi,
  };
}

export async function projectDetail(
  db: Database,
  row: ProjectRow,
  viewer?: { userId?: string | undefined; role?: string | undefined },
): Promise<ProjectDetail> {
  const summary = await projectSummary(db, row);
  const photoRows = await db
    .select()
    .from(photos)
    .where(eq(photos.projectId, row.project.id))
    .orderBy(asc(photos.createdAt));
  const photoSummaries = await Promise.all(photoRows.map((photo) => photoSummary(db, photo)));
  const activityRows = await db
    .select({
      id: projectActivity.id,
      type: projectActivity.type,
      summary: projectActivity.summary,
      actorRole: projectActivity.actorRole,
      createdAt: projectActivity.createdAt,
      email: users.email,
    })
    .from(projectActivity)
    .leftJoin(users, eq(projectActivity.actorUserId, users.id))
    .where(eq(projectActivity.projectId, row.project.id))
    .orderBy(desc(projectActivity.createdAt))
    .limit(20);
  const staffViewer =
    Boolean(viewer?.role) &&
    (viewer?.role === "designer" || viewer?.role === "admin") &&
    row.project.userId !== viewer?.userId;
  const staffMode = staffViewer;
  const latestStaffEdit = activityRows.find((entry) => entry.type === "designer_edit");
  return {
    ...summary,
    photos: photoSummaries,
    staffMode,
    lastStaffEdit: latestStaffEdit
      ? {
          email: latestStaffEdit.email ?? "A designer",
          role: latestStaffEdit.actorRole ?? "designer",
          at: latestStaffEdit.createdAt.toISOString(),
          summary: latestStaffEdit.summary,
        }
      : null,
    activity: activityRows.map((entry) => ({
      id: entry.id,
      type: entry.type,
      summary: entry.summary,
      actorEmail: staffViewer ? entry.email : null,
      actorRole: entry.actorRole,
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}

export async function recordProjectActivity(
  db: Database,
  input: {
    projectId: string;
    type: string;
    summary: string;
    actorUserId?: string | null | undefined;
    actorRole?: string | null | undefined;
    metadata?: Record<string, unknown> | undefined;
  },
): Promise<void> {
  await db.insert(projectActivity).values({
    projectId: input.projectId,
    type: input.type,
    summary: input.summary,
    actorUserId: input.actorUserId ?? null,
    actorRole: input.actorRole ?? null,
    metadata: input.metadata ?? {},
  });
}

export async function listProjects(db: Database, owner: OwnerRef): Promise<ProjectSummary[]> {
  const rows = await db
    .select({
      project: projects,
      template: templates,
      config: projectProductConfigs,
      guestUserId: guestSessions.userId,
      ownerEmail: users.email,
      orderCode: orders.code,
    })
    .from(projects)
    .leftJoin(templates, eq(projects.templateId, templates.id))
    .leftJoin(projectProductConfigs, eq(projectProductConfigs.projectId, projects.id))
    .leftJoin(guestSessions, eq(projects.guestSessionId, guestSessions.id))
    .leftJoin(users, eq(projects.userId, users.id))
    .leftJoin(orders, eq(projects.orderLockId, orders.id))
    .where(and(ownerConditions(owner), isNull(projects.deletedAt)))
    .orderBy(desc(projects.lastEditedAt));

  return Promise.all(rows.map((row) => projectSummary(db, row)));
}

export function resolveProjectConfig(row: ProjectRow): ProductConfig {
  if (!row.config) {
    return defaultProductConfig();
  }
  return {
    size: row.config.sizeKey as ProductConfig["size"],
    binding: row.config.bindingKey as ProductConfig["binding"],
    cover: row.config.coverKey as ProductConfig["cover"],
    pageCount: row.config.pageCount,
  };
}
