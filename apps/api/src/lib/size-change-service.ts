import type { Database } from "@photobook/db";
import {
  documentVersions,
  documents,
  productEvents,
  projectActivity,
  projectProductConfigs,
  projects,
  templates,
  templateVersions,
} from "@photobook/db/schema";
import {
  changeDocumentSize,
  ensureTemplateOriginIds,
  migrateDocument,
  migrateTemplateVariants,
  SizeChangeError,
  templateVariantIsOffered,
  type AdaptationReport,
  type PhotoBookDocument,
  type SizeChangeMode,
  type TemplateSizeVariant,
} from "@photobook/document";
import type { ProductConfig } from "@photobook/projects";
import { validateProductConfig } from "@photobook/projects";
import { and, eq } from "drizzle-orm";

import { HttpError } from "./http";
import {
  assertProductConfigOfferable,
  combinationIsOfferable,
  loadPrintOfferState,
} from "./print-offers";
import { validateIncomingDocument } from "./document-validation";

export interface SizeChangeActor {
  userId: string | null;
  role: string | null;
  email?: string | null;
}

export interface SizeChangePayload {
  fromSize: string;
  toSize: string;
  fromLabel: string;
  toLabel: string;
  mode: SizeChangeMode;
  tier: string | null;
  mappedTemplateElements: number;
  mappedCustomerElements: number;
  flaggedPages: number;
  flaggedPageKeys: string[];
  revision: number;
  adaptation: {
    status: AdaptationReport["status"];
    tier: AdaptationReport["tier"];
    quality: AdaptationReport["quality"];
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

export interface ProjectSizeOptionsResult {
  projectId: string;
  baseSizeId: string;
  currentSize: string;
  binding: string;
  coverType: string;
  pageCount: number;
  options: ProjectSizeOption[];
}

export interface ProjectSizeChangeContextResult {
  projectId: string;
  targetSize: string;
  currentSize: string;
  baseSizeId: string;
  sourceVariantDocument: PhotoBookDocument | null;
  targetVariantDocument: PhotoBookDocument | null;
  targetVariantFlaggedPageKeys: string[];
}

export interface ChangeProjectSizeInput {
  document?: unknown;
  expectedRevision?: number;
}

export interface ChangeProjectSizeResult {
  document: PhotoBookDocument;
  revision: number;
  updatedAt: string;
  sizeChange: SizeChangePayload;
}

function parseVariants(value: unknown): Record<string, TemplateSizeVariant> {
  return migrateTemplateVariants(value);
}

/** Phase 8 order hooks may tighten this check once books can be ordered. */
export function canChangeSize(project: {
  status: string;
  staffLockAt?: Date | null;
  orderLockId?: string | null;
}): boolean {
  return project.status === "draft" && !project.staffLockAt && !project.orderLockId;
}

interface LoadedSizeResources {
  project: typeof projects.$inferSelect;
  documentRow: typeof documents.$inferSelect;
  document: PhotoBookDocument;
  state: Awaited<ReturnType<typeof loadPrintOfferState>>;
  baseSizeId: string;
  variants: Record<string, TemplateSizeVariant>;
  baseDocument: PhotoBookDocument | null;
  templateOfferAutoAdaptedSizes: boolean;
  hasTemplateVersion: boolean;
}

async function loadSizeResources(db: Database, projectId: string): Promise<LoadedSizeResources> {
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project || project.deletedAt) throw new HttpError(404, "Project not found.");
  const [documentRow] = await db
    .select()
    .from(documents)
    .where(eq(documents.projectId, projectId))
    .limit(1);
  if (!documentRow) throw new HttpError(404, "This project has no saved document yet.");
  const document = validateIncomingDocument(documentRow.document, projectId);
  const state = await loadPrintOfferState(db);
  let baseSizeId = document.product.size;
  let variants: Record<string, TemplateSizeVariant> = {};
  let baseDocument: PhotoBookDocument | null = null;
  let templateOfferAutoAdaptedSizes = false;
  let hasTemplateVersion = false;
  if (project.templateId && project.templateVersionId) {
    const [version] = await db
      .select()
      .from(templateVersions)
      .where(
        and(
          eq(templateVersions.id, project.templateVersionId),
          eq(templateVersions.templateId, project.templateId),
        ),
      )
      .limit(1);
    const [template] = await db
      .select({ id: templates.id, offerAutoAdaptedSizes: templates.offerAutoAdaptedSizes })
      .from(templates)
      .where(eq(templates.id, project.templateId))
      .limit(1);
    if (version && template) {
      hasTemplateVersion = true;
      templateOfferAutoAdaptedSizes = template.offerAutoAdaptedSizes;
      baseDocument = ensureTemplateOriginIds(migrateDocument(version.document));
      baseSizeId = version.baseSizeId ?? baseDocument.product.size;
      variants = parseVariants(version.variants);
    }
  }
  return {
    project,
    documentRow,
    document,
    state,
    baseSizeId,
    variants,
    baseDocument,
    templateOfferAutoAdaptedSizes,
    hasTemplateVersion,
  };
}

function targetVariantFor(
  resources: LoadedSizeResources,
  sizeKey: string,
): TemplateSizeVariant | null | undefined {
  if (!resources.hasTemplateVersion) return null;
  if (sizeKey === resources.baseSizeId) return null;
  return resources.variants[sizeKey] ?? null;
}

function templateOfferReason(resources: LoadedSizeResources, sizeKey: string): string | null {
  if (
    !resources.hasTemplateVersion ||
    Object.keys(resources.variants).length === 0 ||
    sizeKey === resources.baseSizeId
  ) {
    return null;
  }
  const variant = resources.variants[sizeKey];
  if (!variant) return "This template has not been adapted to that size yet.";
  if (!templateVariantIsOffered(variant, resources.templateOfferAutoAdaptedSizes)) {
    if (variant.status === "unavailable") return "That template variant is unavailable.";
    return "Auto-adapted sizes are not offered for this template until an admin enables them.";
  }
  if (variant.document.product.size !== sizeKey) return "That template variant is out of date.";
  return null;
}

export async function projectSizeOptions(
  db: Database,
  projectId: string,
): Promise<ProjectSizeOptionsResult> {
  const resources = await loadSizeResources(db, projectId);
  const { document, state, baseSizeId } = resources;
  const binding = document.product.binding;
  const cover = document.product.coverType;
  const pageCount = document.product.pageCount;
  const options = [...state.rules.sizes]
    .sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key))
    .map((size): ProjectSizeOption => {
      const targetConfig: ProductConfig = {
        size: size.key,
        binding,
        cover,
        pageCount,
      };
      const isCurrent = size.key === document.product.size;
      let reason: string | null = null;
      if (!size.enabled) reason = "This size is disabled in the catalog.";
      else if (!size.allowedBindings.includes(binding)) {
        reason = `This size is not available with the ${binding} binding.`;
      } else {
        const issues = validateProductConfig(targetConfig, state.rules);
        if (issues.length > 0) reason = issues[0]!.message;
        else {
          const offer = combinationIsOfferable(targetConfig, state.rules, state.combinations);
          if (!offer.ok) reason = offer.reason;
        }
      }
      if (!reason) reason = templateOfferReason(resources, size.key);
      return {
        sizeKey: size.key,
        label: size.label,
        orientation: size.orientation,
        trimWidthMm: size.trimWidthMm,
        trimHeightMm: size.trimHeightMm,
        current: isCurrent,
        available: !isCurrent && reason === null,
        offered: reason === null,
        reason: isCurrent ? "Current book size" : reason,
      };
    });
  return {
    projectId,
    baseSizeId,
    currentSize: document.product.size,
    binding,
    coverType: cover,
    pageCount,
    options,
  };
}

export async function projectSizeChangeContext(
  db: Database,
  projectId: string,
  targetSize: string,
): Promise<ProjectSizeChangeContextResult> {
  const resources = await loadSizeResources(db, projectId);
  const { project, document, state, baseSizeId, variants, baseDocument } = resources;
  const binding = document.product.binding;
  const cover = document.product.coverType;
  const sizeRule = state.rules.sizes.find((size) => size.key === targetSize);
  if (!sizeRule || !sizeRule.enabled) {
    throw new HttpError(400, "That book size is not currently offered.");
  }
  const targetConfig: ProductConfig = {
    size: targetSize,
    binding,
    cover,
    pageCount: document.product.pageCount,
  };
  const offer = combinationIsOfferable(targetConfig, state.rules, state.combinations);
  if (!offer.ok) throw new HttpError(400, offer.reason);
  const offerReason = templateOfferReason(resources, targetSize);
  if (offerReason) throw new HttpError(400, offerReason);
  if (targetSize === document.product.size) {
    throw new HttpError(400, "The book is already that size.");
  }

  let sourceVariantDocument: PhotoBookDocument | null = null;
  if (
    resources.hasTemplateVersion &&
    baseDocument &&
    document.template?.id === project.templateId
  ) {
    if (document.product.size === baseSizeId) sourceVariantDocument = baseDocument;
    else {
      const sourceVariant = variants[document.product.size];
      sourceVariantDocument = sourceVariant
        ? ensureTemplateOriginIds(sourceVariant.document)
        : null;
    }
  }
  const targetVariant = targetVariantFor(resources, targetSize);
  const targetVariantDocument =
    targetSize === baseSizeId
      ? baseDocument
      : targetVariant
        ? ensureTemplateOriginIds(targetVariant.document)
        : null;
  const targetVariantFlaggedPageKeys = targetVariant
    ? Object.entries(targetVariant.pages)
        .filter(([, meta]) => meta.needsReview || meta.baseChanged)
        .map(([pageKey]) => pageKey)
    : [];
  return {
    projectId,
    targetSize,
    currentSize: document.product.size,
    baseSizeId,
    sourceVariantDocument,
    targetVariantDocument,
    targetVariantFlaggedPageKeys,
  };
}

/**
 * Validates a customer size change against the live catalog and the
 * template's offered variants, maps the document, and persists it as one
 * revision. Binding, cover, page count and content inventory never change.
 */
export async function changeProjectSize(
  db: Database,
  projectId: string,
  targetConfigInput: ProductConfig,
  actor: SizeChangeActor,
  options: ChangeProjectSizeInput = {},
): Promise<ChangeProjectSizeResult> {
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project || project.deletedAt) throw new HttpError(404, "Project not found.");
  if (project.orderLockId) {
    throw new HttpError(423, "This book has been ordered. Duplicate it to make changes.", {
      code: "project_ordered",
    });
  }
  if (project.status !== "draft") {
    throw new HttpError(409, "Archived projects cannot change size.");
  }
  const staff = actor.role === "designer" || actor.role === "admin";
  if (project.staffLockAt && !staff) {
    throw new HttpError(
      423,
      "A designer is reviewing this book. Editing is paused until they unlock it.",
    );
  }
  if (!canChangeSize(project)) {
    throw new HttpError(409, "This project cannot change size right now.");
  }
  const currentConfig = project.productConfig as ProductConfig;
  const targetConfig: ProductConfig = { ...targetConfigInput };
  if (targetConfig.binding !== currentConfig.binding) {
    throw new HttpError(400, "Changing size cannot change the binding.");
  }
  if (targetConfig.cover !== currentConfig.cover) {
    throw new HttpError(400, "Changing size cannot change the cover type.");
  }
  if (targetConfig.pageCount !== currentConfig.pageCount) {
    throw new HttpError(400, "Changing size cannot change the page count.");
  }

  const state = await loadPrintOfferState(db);
  const snapshot = assertProductConfigOfferable(targetConfig, state.rules, state.combinations);
  const targetSizeRule = state.rules.sizes.find((size) => size.key === targetConfig.size);
  if (!targetSizeRule?.enabled) {
    throw new HttpError(400, "That book size is not currently offered.");
  }

  const [documentRow] = await db
    .select()
    .from(documents)
    .where(eq(documents.projectId, projectId))
    .limit(1);
  if (!documentRow) throw new HttpError(404, "This project has no saved document yet.");
  const currentDocument = validateIncomingDocument(documentRow.document, projectId);
  if (currentDocument.product.size === targetConfig.size) {
    throw new HttpError(400, "The book is already that size.");
  }
  const expectedRevision = options.expectedRevision ?? documentRow.revision;
  if (expectedRevision !== documentRow.revision) {
    throw new HttpError(
      409,
      "This design changed while it was being resized. Reload and try again.",
      {
        currentRevision: documentRow.revision,
        document: documentRow.document,
      },
    );
  }

  let targetVariantDocument: PhotoBookDocument | null = null;
  let sourceVariantDocument: PhotoBookDocument | null = null;
  let targetFlaggedPageKeys: string[] = [];
  let templateBaseSizeId = currentDocument.product.size;
  let templateId: string | null = null;

  if (project.templateId && project.templateVersionId) {
    const [version] = await db
      .select()
      .from(templateVersions)
      .where(
        and(
          eq(templateVersions.id, project.templateVersionId),
          eq(templateVersions.templateId, project.templateId),
        ),
      )
      .limit(1);
    const [template] = await db
      .select({ id: templates.id, offerAutoAdaptedSizes: templates.offerAutoAdaptedSizes })
      .from(templates)
      .where(eq(templates.id, project.templateId))
      .limit(1);
    if (version && template) {
      templateId = template.id;
      const baseDocument = ensureTemplateOriginIds(migrateDocument(version.document));
      templateBaseSizeId = version.baseSizeId ?? baseDocument.product.size;
      const variants = parseVariants(version.variants);
      const hasVariantCatalog = Object.keys(variants).length > 0;
      const targetVariant =
        targetConfig.size === templateBaseSizeId ? null : (variants[targetConfig.size] ?? null);
      if (hasVariantCatalog && targetConfig.size !== templateBaseSizeId) {
        if (
          !targetVariant ||
          !templateVariantIsOffered(targetVariant, template.offerAutoAdaptedSizes)
        ) {
          throw new HttpError(
            400,
            "That size is not offered for this template yet. Choose another offered size.",
          );
        }
        if (targetVariant.document.product.size !== targetConfig.size) {
          throw new HttpError(400, "That template size variant is out of date and cannot be used.");
        }
        targetVariantDocument = ensureTemplateOriginIds(targetVariant.document);
        targetFlaggedPageKeys = Object.entries(targetVariant.pages)
          .filter(([, meta]) => meta.needsReview || meta.baseChanged)
          .map(([pageKey]) => pageKey);
      } else if (hasVariantCatalog && targetConfig.size === templateBaseSizeId) {
        targetVariantDocument = baseDocument;
      }
      if (hasVariantCatalog) {
        if (currentDocument.product.size === templateBaseSizeId) {
          sourceVariantDocument = baseDocument;
        } else {
          const sourceVariant = variants[currentDocument.product.size];
          sourceVariantDocument = sourceVariant
            ? ensureTemplateOriginIds(sourceVariant.document)
            : null;
        }
      }
    }
  }

  let serverMapped: ReturnType<typeof changeDocumentSize>;
  try {
    serverMapped = changeDocumentSize({
      projectDocument: currentDocument,
      targetConfig,
      rules: state.rules,
      sourceVariantDocument:
        currentDocument.template?.id === templateId ? sourceVariantDocument : null,
      targetVariantDocument:
        currentDocument.template?.id === templateId ? targetVariantDocument : null,
      targetVariantFlaggedPageKeys: targetFlaggedPageKeys,
      now: new Date().toISOString(),
    });
  } catch (cause) {
    if (cause instanceof SizeChangeError) {
      throw new HttpError(400, cause.message);
    }
    if (cause instanceof Error && cause.message) {
      throw new HttpError(400, cause.message);
    }
    throw cause;
  }
  if (serverMapped.report.status === "rejected") {
    throw new HttpError(
      400,
      serverMapped.issues.join(" ") ||
        "That size cannot be used for this book without re-pagination.",
    );
  }

  let finalDocument = serverMapped.document;
  if (options.document !== undefined) {
    const candidate = validateIncomingDocument(options.document, projectId);
    if (
      candidate.product.size !== targetConfig.size ||
      candidate.product.binding !== targetConfig.binding ||
      candidate.product.coverType !== targetConfig.cover ||
      candidate.product.pageCount !== targetConfig.pageCount
    ) {
      throw new HttpError(
        400,
        "The resized design does not match the selected size configuration.",
      );
    }
    const inventorySignature = (doc: PhotoBookDocument) => {
      const spreads = [doc.cover, ...doc.spreads];
      return JSON.stringify({
        spreads: spreads.map((spread) => ({
          id: spread.id,
          pages: spread.pages.map((page) => page.id),
          elements: spread.elements.map((element) => element.id).sort(),
        })),
      });
    };
    if (inventorySignature(candidate) !== inventorySignature(currentDocument)) {
      throw new HttpError(
        400,
        "Changing size must preserve the book's pages, spreads and element inventory.",
      );
    }
    finalDocument = candidate;
  }

  const now = new Date();
  const fromLabel =
    state.rules.sizes.find((size) => size.key === currentDocument.product.size)?.label ??
    currentDocument.product.size;
  const payload: SizeChangePayload = {
    fromSize: currentDocument.product.size,
    toSize: targetConfig.size,
    fromLabel,
    toLabel: targetSizeRule.label,
    mode: serverMapped.mode,
    tier: serverMapped.tier,
    mappedTemplateElements: serverMapped.mappedTemplateElements,
    mappedCustomerElements: serverMapped.mappedCustomerElements,
    flaggedPages: serverMapped.flaggedPages,
    flaggedPageKeys: targetFlaggedPageKeys,
    revision: expectedRevision + 1,
    adaptation: {
      status: serverMapped.report.status,
      tier: serverMapped.report.tier,
      quality: serverMapped.report.quality,
      issueCount: serverMapped.report.issues.length,
      issues: serverMapped.report.issues.map((issue) => ({
        code: issue.code,
        severity: issue.severity,
        message: issue.message,
        path: issue.path,
        ...(issue.elementId ? { elementId: issue.elementId } : {}),
        ...(issue.spreadId ? { spreadId: issue.spreadId } : {}),
      })),
    },
  };

  const result = await db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(documents)
      .where(eq(documents.projectId, projectId))
      .limit(1)
      .for("update");
    if (!locked) throw new HttpError(404, "This project has no saved document yet.");
    if (locked.revision !== expectedRevision) {
      throw new HttpError(
        409,
        "This design changed while it was being resized. Reload and try again.",
        {
          currentRevision: locked.revision,
          document: locked.document,
        },
      );
    }
    const nextRevision = locked.revision + 1;
    const savedDocument: PhotoBookDocument = {
      ...finalDocument,
      revision: nextRevision,
      updatedAt: now.toISOString(),
    };
    const [updatedDocument] = await tx
      .update(documents)
      .set({
        revision: nextRevision,
        document: savedDocument as unknown as Record<string, unknown>,
        updatedAt: now,
      })
      .where(eq(documents.id, locked.id))
      .returning();
    if (!updatedDocument) throw new HttpError(500, "Could not save the resized book.");
    await tx.insert(documentVersions).values({
      documentId: locked.id,
      revision: nextRevision,
      document: savedDocument as unknown as Record<string, unknown>,
      actorUserId: actor.userId,
      actorRole: actor.role,
    });
    await tx
      .update(projects)
      .set({
        productConfig: targetConfig as unknown as Record<string, unknown>,
        lastEditedAt: now,
        updatedAt: now,
      })
      .where(eq(projects.id, projectId));
    await tx
      .insert(projectProductConfigs)
      .values({
        projectId,
        sizeKey: targetConfig.size,
        bindingKey: targetConfig.binding,
        coverKey: targetConfig.cover,
        pageCount: targetConfig.pageCount,
        sizeSnapshot: snapshot.sizeSnapshot,
        productionSnapshot: snapshot.productionSnapshot,
      })
      .onConflictDoUpdate({
        target: projectProductConfigs.projectId,
        set: {
          sizeKey: targetConfig.size,
          sizeSnapshot: snapshot.sizeSnapshot,
          productionSnapshot: snapshot.productionSnapshot,
          updatedAt: now,
        },
      });
    await tx.insert(projectActivity).values({
      projectId,
      type: "size_changed",
      actorUserId: actor.userId,
      actorRole: actor.role,
      summary: `Changed book size from ${payload.fromLabel} to ${payload.toLabel}`,
      metadata: payload as unknown as Record<string, unknown>,
    });
    await tx.insert(productEvents).values({
      projectId,
      name: "size_changed",
      properties: payload as unknown as Record<string, unknown>,
    });
    return {
      document: savedDocument,
      revision: nextRevision,
      updatedAt: updatedDocument.updatedAt.toISOString(),
    };
  });

  return { ...result, sizeChange: payload };
}
