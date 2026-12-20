import { AuthorizationError } from "@photobook/auth";
import type { Database } from "@photobook/db";
import {
  catalogGroups,
  projects,
  series,
  templateAssets,
  templateGroups,
  templateVersions,
  templates,
  themes,
  users,
} from "@photobook/db/schema";
import {
  autofillDocument,
  buildTemplateVariantMatrixRow,
  computePrintabilityMatrix,
  createTemplateDocument,
  defaultThemes,
  documentSchema,
  ensureTemplateOriginIds,
  hexColorSchema,
  lockTemplateVariantPage,
  markTemplateVariantReviewed,
  matrixKey,
  readaptTemplateVariantPage,
  regenerateTemplateSizeVariant,
  setTemplateVariantStatus,
  templatePageEntries,
  templateVariantIsOffered,
  templateVariantsSchema,
  updateTemplateVariantDocument,
  validateTemplateDocument,
  validateTemplateSizeVariant,
  variantOutOfDatePageKeys,
  type PhotoBookDocument,
  type TemplateSizeVariant,
  type TemplateVariants,
  type Theme,
} from "@photobook/document";
import { getSize } from "@photobook/projects";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { signAssetVariant } from "../lib/admin-assets";
import {
  assertSameOrigin,
  requireAdminMutation,
  resolvePrivilegedSession,
  writeAudit,
} from "../lib/admin-security";
import { HttpError, requireDatabase } from "../lib/http";
import { loadPrintOfferState } from "../lib/print-offers";
import { syncPrintSettings } from "../lib/print-settings";
import { revalidateStorefront, templateRevalidationPaths } from "../lib/revalidate";
import { problemResponses, productConfigSchema } from "../schemas";

const templateStatusSchema = z.enum(["draft", "published", "unpublished", "archived"]);
const templateSortSchema = z.enum(["sort", "name", "updated", "usage"]);

const versionDiffSchema = z.object({
  fromVersion: z.number().int().nullable(),
  toVersion: z.number().int(),
  spreadsAdded: z.number().int(),
  spreadsRemoved: z.number().int(),
  elementsAdded: z.number().int(),
  elementsRemoved: z.number().int(),
  elementsChanged: z.number().int(),
  textChanged: z.number().int(),
  photosChanged: z.number().int(),
  themeChanged: z.boolean(),
  pageCountDelta: z.number().int(),
});

const templateVersionSummarySchema = z.object({
  id: z.string(),
  version: z.number().int(),
  status: z.enum(["draft", "published", "archived"]),
  changeSummary: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  publishedAt: z.string().nullable(),
  createdBy: z.string().nullable(),
  publishedBy: z.string().nullable(),
  previewAssets: z.array(z.record(z.string(), z.unknown())).default([]),
  baseSizeId: z.string().default("20x20"),
  variantSummary: z
    .record(
      z.string(),
      z.object({
        status: z.enum(["auto", "reviewed", "custom", "unavailable"]),
        pageCount: z.number().int(),
        needsReview: z.number().int(),
        locked: z.number().int(),
      }),
    )
    .default({}),
  diff: versionDiffSchema.nullable().optional(),
});

const templateVersionDocumentSchema = templateVersionSummarySchema.extend({
  document: z.record(z.string(), z.unknown()),
  variants: z.record(z.string(), z.unknown()).default({}),
});

const templateVariantResponseSchema = z.object({
  draft: templateVersionDocumentSchema,
  variant: z.record(z.string(), z.unknown()).nullable().optional(),
  generated: z.array(z.string()).default([]),
  skipped: z.array(z.object({ sizeKey: z.string(), reason: z.string() })).default([]),
});

const templateVariantMatrixResponseSchema = z.object({
  templateId: z.string(),
  baseSizeId: z.string(),
  offerAutoAdaptedSizes: z.boolean(),
  binding: z.string(),
  cover: z.string(),
  pageCount: z.number().int(),
  columns: z.array(
    z.object({
      sizeKey: z.string(),
      label: z.string(),
      enabled: z.boolean(),
      bindingAllowed: z.boolean(),
      printable: z.boolean(),
      inHouse: z.boolean(),
      readyToGenerate: z.boolean(),
      needsSetup: z.array(z.string()),
      row: z.object({
        sizeKey: z.string(),
        status: z.enum([
          "auto",
          "reviewed",
          "custom",
          "unavailable",
          "missing",
          "locked",
          "needs_review",
        ]),
        hasVariant: z.boolean(),
        needsReviewCount: z.number().int(),
        lockedCount: z.number().int(),
        baseChangedCount: z.number().int(),
        issueCount: z.number().int(),
        pageCount: z.number().int(),
        outOfDatePageKeys: z.array(z.string()),
        variantCriticalIssues: z.number().int(),
        variantWarningIssues: z.number().int(),
        offered: z.boolean(),
      }),
    }),
  ),
  rows: z.array(
    z.object({
      spreadId: z.string(),
      spreadLabel: z.string(),
      pageKey: z.string(),
      isCover: z.boolean(),
      cells: z.array(
        z.object({
          sizeKey: z.string(),
          status: z.enum([
            "auto",
            "reviewed",
            "custom",
            "unavailable",
            "missing",
            "locked",
            "needs_review",
          ]),
          adaptation: z.enum(["auto", "locked"]).nullable(),
          needsReview: z.boolean(),
          baseChanged: z.boolean(),
          issueCount: z.number().int(),
          tier: z.enum(["uniform", "constraint", "relayout"]).nullable(),
        }),
      ),
    }),
  ),
});

const templateGalleryAssetSchema = z.object({
  assetId: z.uuid(),
  alt: z.string().trim().min(1).max(300),
  focusX: z.number().int().min(0).max(100).default(50),
  focusY: z.number().int().min(0).max(100).default(50),
});

const adminTemplateSummarySchema = z.object({
  id: z.string(),
  key: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  coverImageUrl: z.string(),
  coverAssetId: z.string().nullable(),
  coverAlt: z.string().nullable(),
  coverFocusX: z.number().int(),
  coverFocusY: z.number().int(),
  galleryAssets: z.array(templateGalleryAssetSchema),
  priceFromMinor: z.number().int(),
  currency: z.string(),
  status: templateStatusSchema,
  isCustom: z.boolean(),
  sortOrder: z.number().int(),
  featured: z.boolean(),
  tags: z.array(z.string()),
  gallery: z.array(z.string()),
  availableSizes: z.array(z.string()),
  availableBindings: z.array(z.string()),
  offerAutoAdaptedSizes: z.boolean(),
  minPages: z.number().int(),
  maxPages: z.number().int(),
  translationKey: z.string().nullable(),
  assetIds: z.array(z.string()),
  usageCount: z.number().int(),
  lastEditedBy: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  series: z.object({ id: z.string(), key: z.string(), slug: z.string(), name: z.string() }),
  publishedVersion: templateVersionSummarySchema.nullable(),
  draftVersion: templateVersionSummarySchema.nullable(),
  versionCount: z.number().int(),
  updatedAt: z.string(),
});

const adminTemplateDetailSchema = adminTemplateSummarySchema.extend({
  groups: z.array(
    z.object({ id: z.string(), key: z.string(), slug: z.string(), name: z.string() }),
  ),
  versions: z.array(templateVersionSummarySchema),
  draft: templateVersionDocumentSchema.nullable(),
  published: templateVersionDocumentSchema.nullable(),
});

const templateValidationIssueSchema = z.object({
  code: z.string(),
  severity: z.enum(["critical", "warning", "info"]),
  message: z.string(),
  remedy: z.string(),
  elementId: z.string().optional(),
  spreadId: z.string().optional(),
});

const templateListQuerySchema = z.object({
  q: z.string().max(120).optional(),
  status: templateStatusSchema.optional(),
  seriesId: z.uuid().optional(),
  groupId: z.uuid().optional(),
  featured: z.coerce.boolean().optional(),
  sort: templateSortSchema.default("sort"),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function parseStoredVariants(value: unknown): TemplateVariants {
  const parsed = templateVariantsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : {};
}

function variantSummaryMap(variants: TemplateVariants) {
  return Object.fromEntries(
    Object.entries(variants).map(([sizeKey, variant]) => {
      const pages = Object.values(variant.pages);
      return [
        sizeKey,
        {
          status: variant.status,
          pageCount: variant.document.spreads.reduce(
            (total, spread) => total + spread.pages.length,
            0,
          ),
          needsReview: pages.filter((meta) => meta.needsReview || meta.baseChanged).length,
          locked: pages.filter((meta) => meta.adaptation === "locked").length,
        },
      ];
    }),
  );
}

function versionSummary(row: typeof templateVersions.$inferSelect) {
  const variants = parseStoredVariants(row.variants);
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    changeSummary: row.changeSummary,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: iso(row.publishedAt),
    createdBy: row.createdBy,
    publishedBy: row.publishedBy,
    previewAssets: Array.isArray(row.previewAssets)
      ? (row.previewAssets.filter(
          (entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null,
        ) as Record<string, unknown>[])
      : [],
    baseSizeId: row.baseSizeId ?? "20x20",
    variantSummary: variantSummaryMap(variants),
  };
}

function parsedStoredDocument(document: Record<string, unknown>): Record<string, unknown> {
  const parsed = documentSchema.safeParse(document);
  return parsed.success
    ? (ensureTemplateOriginIds(parsed.data) as unknown as Record<string, unknown>)
    : document;
}

function versionWithDocument(row: typeof templateVersions.$inferSelect) {
  const variants = parseStoredVariants(row.variants);
  const normalizedVariants = Object.fromEntries(
    Object.entries(variants).map(([key, variant]) => [
      key,
      {
        ...variant,
        document: parsedStoredDocument(variant.document as unknown as Record<string, unknown>),
      },
    ]),
  );
  return {
    ...versionSummary(row),
    document: parsedStoredDocument(row.document),
    variants: normalizedVariants,
  };
}

function documentStats(document: Record<string, unknown>) {
  const cover = document.cover as
    { id?: string; elements?: Array<Record<string, unknown>> } | undefined;
  const spreads = Array.isArray(document.spreads)
    ? (document.spreads as Array<{ id?: string; elements?: Array<Record<string, unknown>> }>)
    : [];
  const allSpreadIds = [cover?.id, ...spreads.map((spread) => spread.id)].filter(
    (value): value is string => typeof value === "string",
  );
  const spreadIds = new Set(allSpreadIds);
  const elements = new Map<string, Record<string, unknown>>();
  for (const spread of [cover, ...spreads]) {
    for (const element of spread?.elements ?? []) {
      if (typeof element.id === "string") elements.set(element.id, element);
    }
  }
  const pageCount = Array.isArray(document.spreads)
    ? (document.spreads as Array<{ pages?: unknown[] }>).reduce(
        (total, spread) => total + (Array.isArray(spread.pages) ? spread.pages.length : 0),
        0,
      )
    : 0;
  return { spreadIds, elements, pageCount, theme: document.theme };
}

function diffDocuments(
  previous: Record<string, unknown> | null,
  next: Record<string, unknown>,
  fromVersion: number | null,
  toVersion: number,
) {
  const before = previous ? documentStats(previous) : null;
  const after = documentStats(next);
  let spreadsAdded = 0;
  let spreadsRemoved = 0;
  let elementsAdded = 0;
  let elementsRemoved = 0;
  let elementsChanged = 0;
  let textChanged = 0;
  let photosChanged = 0;
  if (before) {
    for (const id of after.spreadIds) if (!before.spreadIds.has(id)) spreadsAdded += 1;
    for (const id of before.spreadIds) if (!after.spreadIds.has(id)) spreadsRemoved += 1;
    for (const [id, element] of after.elements) {
      const old = before.elements.get(id);
      if (!old) {
        elementsAdded += 1;
        continue;
      }
      if (JSON.stringify(old) !== JSON.stringify(element)) {
        elementsChanged += 1;
        if (element.type === "text" && old.type === "text" && old.content !== element.content) {
          textChanged += 1;
        }
        if (old.type === "photo-frame" && old.photoId !== element.photoId) photosChanged += 1;
      }
    }
    for (const id of before.elements.keys()) if (!after.elements.has(id)) elementsRemoved += 1;
  } else {
    spreadsAdded = after.spreadIds.size;
    elementsAdded = after.elements.size;
  }
  return {
    fromVersion,
    toVersion,
    spreadsAdded,
    spreadsRemoved,
    elementsAdded,
    elementsRemoved,
    elementsChanged,
    textChanged,
    photosChanged,
    themeChanged: before ? JSON.stringify(before.theme) !== JSON.stringify(after.theme) : false,
    pageCountDelta: before ? after.pageCount - before.pageCount : after.pageCount,
  };
}

function themeFromRow(row: typeof themes.$inferSelect): Theme {
  const fallback = defaultThemes.find((entry) => entry.id === row.key) ?? defaultThemes[0]!;
  const accents = Array.isArray(row.palette.accentColors)
    ? row.palette.accentColors.filter((value): value is string => typeof value === "string")
    : [];
  const display = row.fontPairing.display;
  const body = row.fontPairing.body;
  const background = row.backgroundSet[0];
  const stickers = row.stickerSet.filter((value): value is string => typeof value === "string");
  return {
    ...fallback,
    id: row.key,
    accentColors:
      accents.length >= 3 ? [accents[0]!, accents[1]!, accents[2]!] : fallback.accentColors,
    fontPairing: {
      display: typeof display === "string" ? display : fallback.fontPairing.display,
      body: typeof body === "string" ? body : fallback.fontPairing.body,
      ethiopic:
        typeof row.fontPairing.ethiopic === "string"
          ? row.fontPairing.ethiopic
          : (fallback.fontPairing.ethiopic ?? "Noto Sans Ethiopic"),
    },
    ...(background &&
    typeof background === "object" &&
    "type" in background &&
    (background.type === "color" || background.type === "pattern" || background.type === "image")
      ? { background: background as Theme["background"] }
      : {}),
    stickerIds: stickers.length > 0 ? stickers : (fallback.stickerIds ?? []),
    ...(row.defaultLook && typeof row.defaultLook === "object"
      ? { defaultLook: row.defaultLook as Theme["defaultLook"] }
      : {}),
  };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

async function versionsForTemplates(db: Database, templateIds: string[]) {
  if (templateIds.length === 0)
    return new Map<string, Array<typeof templateVersions.$inferSelect>>();
  const rows = await db
    .select()
    .from(templateVersions)
    .where(inArray(templateVersions.templateId, templateIds))
    .orderBy(desc(templateVersions.version));
  const map = new Map<string, Array<typeof templateVersions.$inferSelect>>();
  for (const row of rows) {
    const list = map.get(row.templateId) ?? [];
    list.push(row);
    map.set(row.templateId, list);
  }
  return map;
}

function galleryAssets(value: unknown): Array<z.infer<typeof templateGalleryAssetSchema>> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    if (typeof item.assetId !== "string" || typeof item.alt !== "string") return [];
    return [
      {
        assetId: item.assetId,
        alt: item.alt,
        focusX: typeof item.focusX === "number" ? item.focusX : 50,
        focusY: typeof item.focusY === "number" ? item.focusY : 50,
      },
    ];
  });
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function summaryFromVersionRows(
  template: typeof templates.$inferSelect,
  templateSeries: { id: string; key: string; slug: string; name: string },
  versions: Array<typeof templateVersions.$inferSelect>,
  usageCount = 0,
  resolvedMedia?: { coverUrl?: string | null; galleryUrls?: string[] },
) {
  return {
    id: template.id,
    key: template.key,
    slug: template.slug,
    name: template.name,
    description: template.description,
    coverImageUrl: resolvedMedia?.coverUrl ?? template.coverImageUrl,
    coverAssetId: template.coverAssetId,
    coverAlt: template.coverAlt,
    coverFocusX: template.coverFocusX,
    coverFocusY: template.coverFocusY,
    galleryAssets: galleryAssets(template.galleryAssets),
    priceFromMinor: template.priceFromMinor,
    currency: template.currency.trim(),
    status: template.status,
    isCustom: template.isCustom,
    sortOrder: template.sortOrder,
    featured: template.featured,
    tags: stringArray(template.tags),
    gallery: resolvedMedia?.galleryUrls ?? stringArray(template.gallery),
    availableSizes: stringArray(template.availableSizes),
    availableBindings: stringArray(template.availableBindings),
    offerAutoAdaptedSizes: template.offerAutoAdaptedSizes,
    minPages: template.minPages,
    maxPages: template.maxPages,
    translationKey: template.translationKey,
    assetIds: stringArray(template.assetIds),
    usageCount,
    lastEditedBy:
      typeof template.metadata.updatedBy === "string" ? template.metadata.updatedBy : null,
    metadata: template.metadata,
    series: templateSeries,
    publishedVersion: versions.find((entry) => entry.status === "published")
      ? versionSummary(versions.find((entry) => entry.status === "published")!)
      : null,
    draftVersion: versions.find((entry) => entry.status === "draft")
      ? versionSummary(versions.find((entry) => entry.status === "draft")!)
      : null,
    versionCount: versions.length,
    updatedAt: template.updatedAt.toISOString(),
  };
}

async function resolveTemplateMedia(
  db: Database,
  rows: Array<{
    id: string;
    coverAssetId: string | null;
    galleryAssets: unknown;
  }>,
): Promise<Map<string, { coverUrl?: string | null; galleryUrls?: string[] }>> {
  const ids = [
    ...new Set(
      rows.flatMap((row) => [
        ...(row.coverAssetId ? [row.coverAssetId] : []),
        ...galleryAssets(row.galleryAssets).map((item) => item.assetId),
      ]),
    ),
  ];
  if (ids.length === 0) return new Map();
  const assets = await db.select().from(templateAssets).where(inArray(templateAssets.id, ids));
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const result = new Map<string, { coverUrl?: string | null; galleryUrls?: string[] }>();
  for (const row of rows) {
    const cover = row.coverAssetId ? byId.get(row.coverAssetId) : null;
    const coverUrl = cover ? await signAssetVariant(cover, "card") : null;
    const galleryUrls = await Promise.all(
      galleryAssets(row.galleryAssets).map(async (item) => {
        const asset = byId.get(item.assetId);
        return asset ? signAssetVariant(asset, "detail") : "";
      }),
    );
    result.set(row.id, {
      coverUrl,
      galleryUrls: galleryUrls.filter(Boolean),
    });
  }
  return result;
}

async function loadAdminTemplate(db: Database, id: string) {
  const [row] = await db
    .select({
      template: templates,
      series: {
        id: series.id,
        key: series.key,
        slug: series.slug,
        name: series.name,
      },
    })
    .from(templates)
    .innerJoin(series, eq(templates.seriesId, series.id))
    .where(eq(templates.id, id))
    .limit(1);
  if (!row) throw new HttpError(404, "Template not found.");
  const versions = await db
    .select()
    .from(templateVersions)
    .where(eq(templateVersions.templateId, id))
    .orderBy(desc(templateVersions.version));
  const media = (await resolveTemplateMedia(db, [row.template])).get(id);
  return { ...row, versions, media };
}

async function assertTemplateDocument(
  document: unknown,
  templateId: string,
): Promise<PhotoBookDocument> {
  const parsed = documentSchema.parse(document);
  const expectedProject = `template:${templateId}`;
  if (parsed.projectId !== expectedProject && parsed.projectId !== templateId) {
    throw new HttpError(400, "This document belongs to a different template.");
  }
  return ensureTemplateOriginIds(parsed);
}

function parseTemplateVariantsInput(input: unknown, templateId: string): TemplateVariants {
  const parsed = templateVariantsSchema.safeParse(input ?? {});
  if (!parsed.success) {
    throw new HttpError(
      400,
      `Template variants are invalid: ${parsed.error.issues
        .slice(0, 4)
        .map((issue) => `${issue.path.join(".") || "variants"}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  for (const [sizeKey, variant] of Object.entries(parsed.data)) {
    if (variant.sizeKey !== sizeKey) {
      throw new HttpError(400, `Variant map key ${sizeKey} does not match ${variant.sizeKey}.`);
    }
    const mismatch = validateTemplateSizeVariant(variant, templateId).filter(
      (issue) =>
        issue.code === "variant-template-mismatch" || issue.code === "variant-size-mismatch",
    );
    if (mismatch.length > 0) {
      throw new HttpError(400, mismatch.map((issue) => issue.message).join(" "));
    }
  }
  return parsed.data;
}

async function assertTemplateVariantsForDocument(
  input: TemplateVariants,
  baseDocument: PhotoBookDocument,
): Promise<TemplateVariants> {
  const baseSizeId = baseDocument.product.size;
  // Keep variant documents stamped; this does not rewrite their geometry.
  return Object.fromEntries(
    Object.entries(input).map(([key, variant]) => [
      key,
      {
        ...variant,
        ...(variant.sizeKey === baseSizeId ? {} : {}),
        document: ensureTemplateOriginIds(variant.document),
      },
    ]),
  );
}

async function nextDraftVersion(db: Database, templateId: string): Promise<number> {
  const [row] = await db
    .select({ max: sql<number>`coalesce(max(${templateVersions.version}), 0)` })
    .from(templateVersions)
    .where(eq(templateVersions.templateId, templateId));
  return Number(row?.max ?? 0) + 1;
}

export const adminTemplateRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/templates",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "List templates with their draft and published versions",
        querystring: templateListQuerySchema,
        response: {
          200: z.object({
            items: z.array(adminTemplateSummarySchema),
            total: z.number().int(),
            nextCursor: z.string().nullable(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const conditions = [];
      if (request.query.q) {
        const term = `%${request.query.q.trim()}%`;
        conditions.push(
          or(
            ilike(templates.name, term),
            ilike(templates.slug, term),
            ilike(templates.description, term),
          )!,
        );
      }
      if (request.query.status) conditions.push(eq(templates.status, request.query.status));
      if (request.query.seriesId) conditions.push(eq(templates.seriesId, request.query.seriesId));
      if (request.query.featured !== undefined) {
        conditions.push(eq(templates.featured, request.query.featured));
      }
      if (request.query.groupId) {
        const groupTemplates = db
          .select({ templateId: templateGroups.templateId })
          .from(templateGroups)
          .where(eq(templateGroups.groupId, request.query.groupId));
        conditions.push(inArray(templates.id, groupTemplates));
      }

      const offset = request.query.cursor ? Number.parseInt(request.query.cursor, 10) : 0;
      const safeOffset = Number.isFinite(offset) && offset >= 0 ? offset : 0;
      const order =
        request.query.sort === "name"
          ? [asc(templates.name)]
          : request.query.sort === "updated"
            ? [desc(templates.updatedAt)]
            : request.query.sort === "usage"
              ? [
                  desc(
                    sql`(SELECT count(*) FROM projects p WHERE p.template_id = ${templates.id} AND p.deleted_at IS NULL)`,
                  ),
                ]
              : [asc(templates.sortOrder), asc(templates.name)];

      const rows = await db
        .select({
          template: templates,
          series: {
            id: series.id,
            key: series.key,
            slug: series.slug,
            name: series.name,
          },
        })
        .from(templates)
        .innerJoin(series, eq(templates.seriesId, series.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(...order)
        .limit(request.query.limit)
        .offset(safeOffset);
      const [{ total = 0 } = { total: 0 }] = await db
        .select({ total: count() })
        .from(templates)
        .where(conditions.length > 0 ? and(...conditions) : undefined);
      const ids = rows.map((row) => row.template.id);
      const [versions, usageRows] = await Promise.all([
        versionsForTemplates(db, ids),
        ids.length > 0
          ? db
              .select({ templateId: projects.templateId, total: count() })
              .from(projects)
              .where(and(inArray(projects.templateId, ids), isNull(projects.deletedAt)))
              .groupBy(projects.templateId)
          : Promise.resolve([]),
      ]);
      const usage = new Map(
        usageRows
          .filter((row): row is { templateId: string; total: number } => Boolean(row.templateId))
          .map((row) => [row.templateId, Number(row.total)]),
      );
      const media = await resolveTemplateMedia(
        db,
        rows.map((row) => row.template),
      );
      reply.header("cache-control", "no-store");
      return {
        items: rows.map((row) =>
          summaryFromVersionRows(
            row.template,
            row.series,
            versions.get(row.template.id) ?? [],
            usage.get(row.template.id) ?? 0,
            media.get(row.template.id),
          ),
        ),
        total: Number(total),
        nextCursor:
          safeOffset + rows.length < Number(total) ? String(safeOffset + rows.length) : null,
      };
    },
  );

  app.post(
    "/templates",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Create a template and its first editable draft",
        body: z.object({
          name: z.string().min(1).max(120),
          slug: z.string().min(1).max(100).optional(),
          description: z.string().max(2000).nullable().optional(),
          seriesId: z.uuid().optional(),
          seriesSlug: z.string().min(1).max(120).optional(),
          priceFromMinor: z.number().int().nonnegative().optional(),
          currency: z.string().length(3).optional(),
          coverImageUrl: z.string().min(1).max(2000).optional(),
          metadata: z.record(z.string(), z.unknown()).optional(),
          config: productConfigSchema.optional(),
          themeKey: z.string().min(1).max(120).optional(),
          tags: z.array(z.string().max(40)).max(30).optional(),
          gallery: z.array(z.string().max(2000)).max(20).optional(),
          availableSizes: z.array(z.string().max(40)).max(10).optional(),
          availableBindings: z.array(z.string().max(40)).max(10).optional(),
          offerAutoAdaptedSizes: z.boolean().optional(),
          minPages: z.number().int().min(4).max(400).optional(),
          maxPages: z.number().int().min(4).max(400).optional(),
          featured: z.boolean().optional(),
          translationKey: z.string().max(160).nullable().optional(),
          assetIds: z.array(z.uuid()).max(100).optional(),
        }),
        response: { 201: adminTemplateDetailSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const seriesRow = request.body.seriesId
        ? (await db.select().from(series).where(eq(series.id, request.body.seriesId)).limit(1))[0]
        : request.body.seriesSlug
          ? (
              await db
                .select()
                .from(series)
                .where(
                  or(
                    eq(series.slug, request.body.seriesSlug),
                    eq(series.key, request.body.seriesSlug),
                  ),
                )
                .limit(1)
            )[0]
          : (await db.select().from(series).where(eq(series.slug, "custom")).limit(1))[0];
      if (!seriesRow) throw new HttpError(400, "Choose a valid series.");
      const slug = slugify(request.body.slug ?? request.body.name);
      if (!slug) throw new HttpError(400, "The template needs a usable slug.");

      const [theme] = await db
        .select()
        .from(themes)
        .where(eq(themes.key, request.body.themeKey ?? "minimal"))
        .limit(1);
      const themeDefinition = theme
        ? themeFromRow(theme)
        : (defaultThemes.find((entry) => entry.id === (request.body.themeKey ?? "minimal")) ??
          defaultThemes[0]!);
      const config =
        request.body.config ??
        ({
          size: "20x20",
          binding: "hardcover",
          cover: "softcover",
          pageCount: 24,
        } as const);

      await syncPrintSettings(db);
      const created = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ id: templates.id })
          .from(templates)
          .where(eq(templates.slug, slug))
          .limit(1);
        if (existing) throw new HttpError(409, "A template with that slug already exists.");

        const [template] = await tx
          .insert(templates)
          .values({
            key: `template.admin.${slug}`,
            slug,
            seriesId: seriesRow.id,
            themeId: theme?.id ?? null,
            name: request.body.name,
            description: request.body.description ?? null,
            coverImageUrl:
              request.body.coverImageUrl ??
              seriesRow.heroImageUrl ??
              "/templates/custom-blank-classic.webp",
            priceFromMinor: request.body.priceFromMinor ?? 0,
            currency: (request.body.currency ?? "ETB").toUpperCase(),
            status: "draft",
            isCustom: seriesRow.slug === "custom",
            sortOrder: 1000,
            tags: request.body.tags ?? [],
            gallery: request.body.gallery ?? [],
            availableSizes: request.body.availableSizes ?? [],
            availableBindings: request.body.availableBindings ?? [],
            offerAutoAdaptedSizes: request.body.offerAutoAdaptedSizes ?? false,
            minPages: request.body.minPages ?? 4,
            maxPages: request.body.maxPages ?? 400,
            featured: request.body.featured ?? false,
            translationKey: request.body.translationKey ?? `template.${slug}`,
            assetIds: request.body.assetIds ?? [],
            metadata: {
              ...(request.body.metadata ?? {}),
              createdBy: session.userId,
              updatedBy: session.email,
            },
          })
          .returning();
        if (!template) throw new HttpError(500, "Could not create the template.");

        const document = ensureTemplateOriginIds(
          createTemplateDocument({
            templateId: template.id,
            name: template.name,
            config,
            theme: themeDefinition,
          }),
        );
        await tx.insert(templateVersions).values({
          templateId: template.id,
          version: 1,
          status: "draft",
          document: document as unknown as Record<string, unknown>,
          baseSizeId: document.product.size,
          variants: {},
          createdBy: session.userId,
          changeSummary: "Initial draft",
        });
        await writeAudit(tx as unknown as Database, {
          actorUserId: session.userId,
          action: "template.create",
          entityType: "template",
          entityId: template.id,
          requestId: request.id,
          after: { name: template.name, slug: template.slug, series: seriesRow.key },
        });
        return template;
      });

      reply.header("cache-control", "no-store");
      const loaded = await loadAdminTemplate(db, created.id);
      const versions = loaded.versions;
      const published = versions.find((entry) => entry.status === "published") ?? null;
      const draft = versions.find((entry) => entry.status === "draft") ?? null;
      reply.code(201);
      return {
        ...summaryFromVersionRows(loaded.template, loaded.series, versions, 0, loaded.media),
        groups: [],
        versions: versions.map(versionSummary),
        draft: draft ? versionWithDocument(draft) : null,
        published: published ? versionWithDocument(published) : null,
      };
    },
  );

  app.get(
    "/templates/:id",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Template detail with draft and published documents",
        params: z.object({ id: z.uuid() }),
        response: { 200: adminTemplateDetailSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const loaded = await loadAdminTemplate(db, request.params.id);
      const groups = await db
        .select({
          id: catalogGroups.id,
          key: catalogGroups.key,
          slug: catalogGroups.slug,
          name: catalogGroups.name,
        })
        .from(templateGroups)
        .innerJoin(catalogGroups, eq(templateGroups.groupId, catalogGroups.id))
        .where(eq(templateGroups.templateId, request.params.id))
        .orderBy(asc(catalogGroups.sortOrder), asc(catalogGroups.name));
      const versions = loaded.versions;
      const published = versions.find((entry) => entry.status === "published") ?? null;
      const draft = versions.find((entry) => entry.status === "draft") ?? null;
      reply.header("cache-control", "no-store");
      return {
        ...summaryFromVersionRows(loaded.template, loaded.series, versions, 0, loaded.media),
        groups,
        versions: versions.map((entry, index) => ({
          ...versionSummary(entry),
          diff: diffDocuments(
            index + 1 < versions.length
              ? (versions[index + 1]!.document as Record<string, unknown>)
              : null,
            entry.document as Record<string, unknown>,
            index + 1 < versions.length ? versions[index + 1]!.version : null,
            entry.version,
          ),
        })),
        draft: draft ? versionWithDocument(draft) : null,
        published: published ? versionWithDocument(published) : null,
      };
    },
  );

  app.patch(
    "/templates/:id",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Update template metadata, groups or visibility",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          name: z.string().min(1).max(120).optional(),
          slug: z.string().min(1).max(100).optional(),
          description: z.string().max(2000).nullable().optional(),
          coverImageUrl: z.string().min(1).max(2000).optional(),
          coverAssetId: z.uuid().nullable().optional(),
          coverAlt: z.string().trim().min(1).max(300).nullable().optional(),
          coverFocusX: z.number().int().min(0).max(100).optional(),
          coverFocusY: z.number().int().min(0).max(100).optional(),
          galleryAssets: z.array(templateGalleryAssetSchema).max(20).optional(),
          priceFromMinor: z.number().int().nonnegative().optional(),
          currency: z.string().length(3).optional(),
          seriesId: z.uuid().optional(),
          groupIds: z.array(z.uuid()).max(20).optional(),
          metadata: z.record(z.string(), z.unknown()).optional(),
          status: templateStatusSchema.optional(),
          tags: z.array(z.string().max(40)).max(30).optional(),
          gallery: z.array(z.string().max(2000)).max(20).optional(),
          availableSizes: z.array(z.string().max(40)).max(10).optional(),
          availableBindings: z.array(z.string().max(40)).max(10).optional(),
          offerAutoAdaptedSizes: z.boolean().optional(),
          minPages: z.number().int().min(4).max(400).optional(),
          maxPages: z.number().int().min(4).max(400).optional(),
          featured: z.boolean().optional(),
          translationKey: z.string().max(160).nullable().optional(),
          assetIds: z.array(z.uuid()).max(100).optional(),
        }),
        response: { 200: adminTemplateDetailSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const changesVisibility =
        request.body.status !== undefined ||
        request.body.priceFromMinor !== undefined ||
        request.body.currency !== undefined ||
        request.body.seriesId !== undefined ||
        request.body.groupIds !== undefined ||
        request.body.featured !== undefined ||
        request.body.offerAutoAdaptedSizes !== undefined;
      if (changesVisibility && session.role !== "admin") {
        throw new AuthorizationError(
          403,
          "forbidden",
          "Only an admin can change visibility or price.",
        );
      }
      if (changesVisibility) {
        await requireAdminMutation(request, db);
      }

      const [current] = await db
        .select()
        .from(templates)
        .where(eq(templates.id, request.params.id))
        .limit(1);
      if (!current) throw new HttpError(404, "Template not found.");
      if (request.body.seriesId) {
        const [targetSeries] = await db
          .select({ id: series.id })
          .from(series)
          .where(eq(series.id, request.body.seriesId))
          .limit(1);
        if (!targetSeries) throw new HttpError(400, "Choose a valid series.");
      }
      const mediaAssetIds = [
        ...(request.body.coverAssetId ? [request.body.coverAssetId] : []),
        ...(request.body.galleryAssets ?? []).map((item) => item.assetId),
      ];
      if (mediaAssetIds.length > 0) {
        const unique = [...new Set(mediaAssetIds)];
        const found = await db
          .select({ id: templateAssets.id, isActive: templateAssets.isActive })
          .from(templateAssets)
          .where(inArray(templateAssets.id, unique));
        const foundIds = new Set(found.map((asset) => asset.id));
        const missing = unique.filter((id) => !foundIds.has(id));
        if (missing.length > 0) {
          throw new HttpError(400, "Choose cover and gallery images from the asset library.");
        }
        const inactive = found.filter((asset) => !asset.isActive);
        if (inactive.length > 0) {
          throw new HttpError(409, "Restore archived assets before using them in a template.");
        }
      }
      if (request.body.galleryAssets) {
        const ids = request.body.galleryAssets.map((item) => item.assetId);
        if (new Set(ids).size !== ids.length) {
          throw new HttpError(400, "Each gallery image can appear only once.");
        }
      }
      if (request.body.groupIds) {
        const uniqueGroupIds = [...new Set(request.body.groupIds)];
        if (uniqueGroupIds.length !== request.body.groupIds.length) {
          throw new HttpError(400, "Choose each catalog group once.");
        }
        if (uniqueGroupIds.length > 0) {
          const found = await db
            .select({ id: catalogGroups.id })
            .from(catalogGroups)
            .where(inArray(catalogGroups.id, uniqueGroupIds));
          if (found.length !== uniqueGroupIds.length) {
            throw new HttpError(400, "Choose valid catalog groups.");
          }
        }
      }
      const nextMinPages = request.body.minPages ?? current.minPages;
      const nextMaxPages = request.body.maxPages ?? current.maxPages;
      if (nextMinPages < 4 || nextMaxPages < nextMinPages || nextMaxPages > 400) {
        throw new HttpError(400, "Page limits must satisfy 4 <= min pages <= max pages <= 400.");
      }
      if (request.body.slug) {
        const nextSlug = slugify(request.body.slug);
        const [duplicate] = await db
          .select({ id: templates.id })
          .from(templates)
          .where(and(eq(templates.slug, nextSlug), sql`${templates.id} <> ${current.id}`))
          .limit(1);
        if (duplicate) throw new HttpError(409, "A template with that slug already exists.");
      }

      await db.transaction(async (tx) => {
        if (request.body.status === "published") {
          const [publishedVersion] = await tx
            .select({ id: templateVersions.id })
            .from(templateVersions)
            .where(
              and(
                eq(templateVersions.templateId, current.id),
                eq(templateVersions.status, "published"),
              ),
            )
            .limit(1);
          if (!publishedVersion) {
            throw new HttpError(409, "Publish a template version before making it visible.");
          }
        }
        await tx
          .update(templates)
          .set({
            ...(request.body.name ? { name: request.body.name } : {}),
            ...(request.body.slug ? { slug: slugify(request.body.slug) } : {}),
            ...(request.body.description !== undefined
              ? { description: request.body.description }
              : {}),
            ...(request.body.coverImageUrl ? { coverImageUrl: request.body.coverImageUrl } : {}),
            ...(request.body.coverAssetId !== undefined
              ? { coverAssetId: request.body.coverAssetId }
              : {}),
            ...(request.body.coverAlt !== undefined ? { coverAlt: request.body.coverAlt } : {}),
            ...(request.body.coverFocusX !== undefined
              ? { coverFocusX: request.body.coverFocusX }
              : {}),
            ...(request.body.coverFocusY !== undefined
              ? { coverFocusY: request.body.coverFocusY }
              : {}),
            ...(request.body.galleryAssets ? { galleryAssets: request.body.galleryAssets } : {}),
            ...(request.body.priceFromMinor !== undefined
              ? { priceFromMinor: request.body.priceFromMinor }
              : {}),
            ...(request.body.currency ? { currency: request.body.currency.toUpperCase() } : {}),
            ...(request.body.seriesId ? { seriesId: request.body.seriesId } : {}),
            ...(request.body.status ? { status: request.body.status } : {}),
            ...(request.body.tags ? { tags: request.body.tags } : {}),
            ...(request.body.gallery ? { gallery: request.body.gallery } : {}),
            ...(request.body.availableSizes ? { availableSizes: request.body.availableSizes } : {}),
            ...(request.body.availableBindings
              ? { availableBindings: request.body.availableBindings }
              : {}),
            ...(request.body.offerAutoAdaptedSizes !== undefined
              ? { offerAutoAdaptedSizes: request.body.offerAutoAdaptedSizes }
              : {}),
            ...(request.body.minPages !== undefined ? { minPages: request.body.minPages } : {}),
            ...(request.body.maxPages !== undefined ? { maxPages: request.body.maxPages } : {}),
            ...(request.body.featured !== undefined ? { featured: request.body.featured } : {}),
            ...(request.body.translationKey !== undefined
              ? { translationKey: request.body.translationKey }
              : {}),
            ...(request.body.assetIds ? { assetIds: request.body.assetIds } : {}),
            ...(request.body.metadata
              ? { metadata: { ...current.metadata, ...request.body.metadata } }
              : {}),
            metadata: {
              ...current.metadata,
              ...(request.body.metadata ?? {}),
              updatedBy: session.email,
            },
            updatedAt: new Date(),
          })
          .where(eq(templates.id, current.id));

        if (request.body.groupIds) {
          await tx.delete(templateGroups).where(eq(templateGroups.templateId, current.id));
          if (request.body.groupIds.length > 0) {
            await tx.insert(templateGroups).values(
              request.body.groupIds.map((groupId, index) => ({
                templateId: current.id,
                groupId,
                isPrimary: index === 0,
              })),
            );
          }
        }

        await writeAudit(tx as unknown as Database, {
          actorUserId: session.userId,
          action: "template.update",
          entityType: "template",
          entityId: current.id,
          requestId: request.id,
          before: {
            name: current.name,
            slug: current.slug,
            status: current.status,
            priceFromMinor: current.priceFromMinor,
          },
          after: request.body,
        });
      });

      const loaded = await loadAdminTemplate(db, request.params.id);
      const groups = await db
        .select({
          id: catalogGroups.id,
          key: catalogGroups.key,
          slug: catalogGroups.slug,
          name: catalogGroups.name,
        })
        .from(templateGroups)
        .innerJoin(catalogGroups, eq(templateGroups.groupId, catalogGroups.id))
        .where(eq(templateGroups.templateId, request.params.id));
      const published = loaded.versions.find((entry) => entry.status === "published") ?? null;
      const draft = loaded.versions.find((entry) => entry.status === "draft") ?? null;
      await revalidateStorefront(
        templateRevalidationPaths({ ...loaded.template, previousSlug: current.slug }),
      );
      reply.header("cache-control", "no-store");
      return {
        ...summaryFromVersionRows(loaded.template, loaded.series, loaded.versions, 0, loaded.media),
        groups,
        versions: loaded.versions.map(versionSummary),
        draft: draft ? versionWithDocument(draft) : null,
        published: published ? versionWithDocument(published) : null,
      };
    },
  );

  app.put(
    "/templates/:id/draft",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Save the template draft document, base size and size variants",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          document: z.unknown(),
          baseSizeId: z.string().min(1).max(64).optional(),
          variants: z.unknown().optional(),
        }),
        response: {
          200: z.object({ draft: templateVersionDocumentSchema }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const document = await assertTemplateDocument(request.body.document, request.params.id);
      const baseSizeId = request.body.baseSizeId ?? document.product.size;
      if (baseSizeId !== document.product.size) {
        throw new HttpError(400, "The base size must match the base document product size.");
      }
      const suppliedVariants =
        request.body.variants !== undefined
          ? parseTemplateVariantsInput(request.body.variants, request.params.id)
          : null;
      const saved = await db.transaction(async (tx) => {
        const [template] = await tx
          .select({ id: templates.id, name: templates.name })
          .from(templates)
          .where(eq(templates.id, request.params.id))
          .limit(1)
          .for("update");
        if (!template) throw new HttpError(404, "Template not found.");

        const [draft] = await tx
          .select()
          .from(templateVersions)
          .where(
            and(eq(templateVersions.templateId, template.id), eq(templateVersions.status, "draft")),
          )
          .limit(1)
          .for("update");

        const now = new Date();
        if (draft) {
          document.template = {
            id: template.id,
            name: template.name,
            version: draft.version,
          };
          const variants = suppliedVariants
            ? await assertTemplateVariantsForDocument(suppliedVariants, document)
            : parseStoredVariants(draft.variants);
          const [updated] = await tx
            .update(templateVersions)
            .set({
              document: document as unknown as Record<string, unknown>,
              baseSizeId,
              variants: variants as unknown as Record<string, unknown>,
              updatedAt: now,
            })
            .where(eq(templateVersions.id, draft.id))
            .returning();
          if (!updated) throw new HttpError(500, "Could not save the draft.");
          await writeAudit(tx as unknown as Database, {
            actorUserId: session.userId,
            action: "template.draft.save",
            entityType: "template",
            entityId: template.id,
            requestId: request.id,
            metadata: { version: draft.version },
          });
          return updated;
        }

        const version = await nextDraftVersion(tx as unknown as Database, template.id);
        document.template = { id: template.id, name: template.name, version };
        const [created] = await tx
          .insert(templateVersions)
          .values({
            templateId: template.id,
            version,
            status: "draft",
            document: document as unknown as Record<string, unknown>,
            baseSizeId,
            variants: (suppliedVariants
              ? await assertTemplateVariantsForDocument(suppliedVariants, document)
              : {}) as unknown as Record<string, unknown>,
            createdBy: session.userId,
            changeSummary: "Draft",
          })
          .returning();
        if (!created) throw new HttpError(500, "Could not create the draft.");
        await writeAudit(tx as unknown as Database, {
          actorUserId: session.userId,
          action: "template.draft.create",
          entityType: "template",
          entityId: template.id,
          requestId: request.id,
          metadata: { version },
        });
        return created;
      });

      reply.header("cache-control", "no-store");
      return { draft: versionWithDocument(saved) };
    },
  );

  app.post(
    "/templates/:id/submit",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Submit a template draft for admin review",
        params: z.object({ id: z.uuid() }),
        body: z.object({ note: z.string().max(500).optional() }).default({}),
        response: { 200: adminTemplateSummarySchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const [template] = await db
        .select()
        .from(templates)
        .where(eq(templates.id, request.params.id))
        .limit(1);
      if (!template) throw new HttpError(404, "Template not found.");
      const [draft] = await db
        .select({ id: templateVersions.id })
        .from(templateVersions)
        .where(
          and(eq(templateVersions.templateId, template.id), eq(templateVersions.status, "draft")),
        )
        .limit(1);
      if (!draft) throw new HttpError(409, "Save a draft before submitting it for review.");
      await db.transaction(async (tx) => {
        await tx
          .update(templates)
          .set({
            metadata: {
              ...template.metadata,
              reviewStatus: "in_review",
              reviewNote: request.body.note ?? null,
              submittedAt: new Date().toISOString(),
              submittedBy: session.userId,
            },
            updatedAt: new Date(),
          })
          .where(eq(templates.id, template.id));
        await writeAudit(tx as unknown as Database, {
          actorUserId: session.userId,
          action: "template.submit",
          entityType: "template",
          entityId: template.id,
          requestId: request.id,
          metadata: { note: request.body.note ?? null },
        });
      });
      const loaded = await loadAdminTemplate(db, request.params.id);
      reply.header("cache-control", "no-store");
      return summaryFromVersionRows(
        loaded.template,
        loaded.series,
        loaded.versions,
        0,
        loaded.media,
      );
    },
  );

  app.post(
    "/templates/:id/publish",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        tags: ["admin-templates"],
        summary: "Publish the current draft as an immutable template version",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          document: z.unknown().optional(),
          baseSizeId: z.string().min(1).max(64).optional(),
          variants: z.unknown().optional(),
          offerAutoAdaptedSizes: z.boolean().optional(),
          changeSummary: z.string().max(500).optional(),
          acknowledgeWarnings: z.boolean().optional(),
          allowUnlicensed: z.boolean().optional(),
          overrideReason: z.string().max(500).optional(),
        }),
        response: {
          200: z.object({
            published: templateVersionSummarySchema,
            warnings: z.array(templateValidationIssueSchema),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const result = await db.transaction(async (tx) => {
        const [template] = await tx
          .select()
          .from(templates)
          .where(eq(templates.id, request.params.id))
          .limit(1)
          .for("update");
        if (!template) throw new HttpError(404, "Template not found.");

        const [draft] = await tx
          .select()
          .from(templateVersions)
          .where(
            and(eq(templateVersions.templateId, template.id), eq(templateVersions.status, "draft")),
          )
          .limit(1)
          .for("update");
        if (!draft) throw new HttpError(409, "Save a draft before publishing.");

        const source = request.body?.document ?? draft.document;
        const parsed = await assertTemplateDocument(source, template.id);
        const sourceBaseSizeId =
          request.body?.baseSizeId ?? draft.baseSizeId ?? parsed.product.size;
        if (sourceBaseSizeId !== parsed.product.size) {
          throw new HttpError(400, "The base size must match the base document product size.");
        }
        const offerAutoAdaptedSizes =
          request.body?.offerAutoAdaptedSizes ?? template.offerAutoAdaptedSizes ?? false;
        const suppliedVariants =
          request.body?.variants !== undefined
            ? parseTemplateVariantsInput(request.body.variants, template.id)
            : parseStoredVariants(draft.variants);
        const variants = await assertTemplateVariantsForDocument(suppliedVariants, parsed);
        const issues = validateTemplateDocument(parsed);
        for (const [sizeKey, variant] of Object.entries(variants)) {
          if (!templateVariantIsOffered(variant, offerAutoAdaptedSizes)) continue;
          for (const issue of validateTemplateSizeVariant(variant, template.id)) {
            if (issue.severity === "info") continue;
            issues.push({
              ...issue,
              code: `variant-${sizeKey}-${issue.code}`,
              message: `Size ${sizeKey}: ${issue.message}`,
              remedy: `Edit the ${sizeKey} variant or mark it unavailable before publishing.`,
              ...(issue.elementId ? { elementId: issue.elementId } : {}),
              ...(issue.spreadId ? { spreadId: issue.spreadId } : {}),
            });
          }
        }
        const pageCount = parsed.spreads.reduce((total, spread) => total + spread.pages.length, 0);
        if (pageCount < template.minPages || pageCount > template.maxPages) {
          issues.push({
            code: "template-page-range",
            severity: "critical",
            message: `The book has ${pageCount} pages but the template allows ${template.minPages}–${template.maxPages}.`,
            remedy: "Add or remove spreads, or update the template page limits.",
          });
        }
        const linkedAssetIds = [
          ...stringArray(template.assetIds),
          ...(template.coverAssetId ? [template.coverAssetId] : []),
          ...galleryAssets(template.galleryAssets).map((item) => item.assetId),
          ...Object.values(parsed.assets)
            .map((asset) => asset.templateAssetId)
            .filter((value): value is string => Boolean(value)),
          ...[parsed.cover, ...parsed.spreads]
            .flatMap((spread) => spread.elements)
            .map((element) =>
              element.type === "photo-frame" ? element.templatePhotoSlot?.sampleAssetId : null,
            )
            .filter((value): value is string => Boolean(value)),
        ];
        if (linkedAssetIds.length > 0) {
          const linkedAssets = await tx
            .select({
              id: templateAssets.id,
              name: templateAssets.name,
              licence: templateAssets.licence,
              publicUse: templateAssets.publicUse,
              isActive: templateAssets.isActive,
            })
            .from(templateAssets)
            .where(inArray(templateAssets.id, [...new Set(linkedAssetIds)]));
          const found = new Set(linkedAssets.map((asset) => asset.id));
          for (const assetId of new Set(linkedAssetIds)) {
            if (!found.has(assetId)) {
              issues.push({
                code: "missing-template-asset",
                severity: "critical",
                message: "A linked asset is missing from the asset library.",
                remedy: "Relink the asset or remove it from the template.",
              });
            }
          }
          const unlicensed = linkedAssets.filter(
            (asset) => asset.licence.trim().length === 0 || !asset.publicUse || !asset.isActive,
          );
          if (unlicensed.length > 0) {
            issues.push({
              code: "unlicensed-template-asset",
              severity: request.body?.allowUnlicensed ? "warning" : "critical",
              message: `Public-template licence approval is missing for ${unlicensed.map((asset) => asset.name).join(", ")}.`,
              remedy:
                "Fill in the source/licence, allow public use and reactivate the asset, or use an audited admin override.",
            });
          }
        }
        if (template.coverAssetId && !template.coverAlt?.trim()) {
          issues.push({
            code: "cover-alt-required",
            severity: "critical",
            message: "The cover image needs alternative text before publishing.",
            remedy: "Add a short description of the cover image in template media.",
          });
        }
        for (const image of galleryAssets(template.galleryAssets)) {
          if (!image.alt.trim()) {
            issues.push({
              code: "gallery-alt-required",
              severity: "critical",
              message: "Every gallery image needs alternative text before publishing.",
              remedy: "Describe each gallery image in template media.",
            });
          }
        }
        let critical = issues.filter((issue) => issue.severity === "critical");
        const warnings = issues.filter((issue) => issue.severity === "warning");
        const notes = issues.filter((issue) => issue.severity === "info");
        if (
          critical.length > 0 &&
          request.body?.allowUnlicensed &&
          critical.every((issue) => issue.code === "unlicensed-template-asset")
        ) {
          critical = [];
        } else if (critical.length > 0) {
          throw new HttpError(400, critical.map((issue) => issue.message).join(" "));
        }
        if (request.body?.allowUnlicensed && !request.body.overrideReason?.trim()) {
          throw new HttpError(400, "An admin override needs a reason.");
        }
        if (warnings.length > 0 && !request.body?.acknowledgeWarnings) {
          throw new HttpError(
            409,
            "Template warnings need confirmation before publishing. Review the preflight and publish again.",
          );
        }

        parsed.template = {
          id: template.id,
          name: template.name,
          version: draft.version,
        };
        const storedVariants = Object.fromEntries(
          Object.entries(variants).map(([key, variant]) => [
            key,
            {
              ...variant,
              document: {
                ...variant.document,
                projectId: parsed.projectId,
                template: parsed.template,
              },
            },
          ]),
        ) as Record<string, TemplateSizeVariant>;
        const now = new Date();
        await tx
          .update(templateVersions)
          .set({ status: "archived" })
          .where(
            and(
              eq(templateVersions.templateId, template.id),
              eq(templateVersions.status, "published"),
            ),
          );
        const [published] = await tx
          .update(templateVersions)
          .set({
            status: "published",
            document: parsed as unknown as Record<string, unknown>,
            baseSizeId: sourceBaseSizeId,
            variants: storedVariants as unknown as Record<string, unknown>,
            publishedAt: now,
            publishedBy: admin.userId,
            updatedAt: now,
            changeSummary: request.body?.changeSummary ?? draft.changeSummary,
            previewAssets: [
              { kind: "cover", url: template.coverImageUrl, spreadId: parsed.cover.id },
              ...stringArray(template.gallery).map((url, index) => ({
                kind: "gallery",
                url,
                index,
              })),
              ...parsed.spreads.slice(0, 12).map((spread, index) => ({
                kind: "spread",
                spreadId: spread.id,
                index,
              })),
            ],
          })
          .where(eq(templateVersions.id, draft.id))
          .returning();
        if (!published) throw new HttpError(500, "Could not publish the template.");

        await tx
          .update(templates)
          .set({
            status: "published",
            offerAutoAdaptedSizes,
            metadata: {
              ...template.metadata,
              reviewStatus: "published",
              publishedAt: now.toISOString(),
              publishedVersion: published.version,
            },
            updatedAt: now,
          })
          .where(eq(templates.id, template.id));
        await writeAudit(tx as unknown as Database, {
          actorUserId: admin.userId,
          action: "template.publish",
          entityType: "template",
          entityId: template.id,
          requestId: request.id,
          metadata: {
            version: published.version,
            warnings: warnings.map((issue) => issue.code),
            variantSizes: Object.keys(storedVariants),
            offerAutoAdaptedSizes,
            licenceOverride: Boolean(request.body?.allowUnlicensed),
            overrideReason: request.body?.overrideReason ?? null,
          },
        });
        return { published: versionSummary(published), warnings: [...warnings, ...notes] };
      });

      const loaded = await loadAdminTemplate(db, request.params.id);
      await revalidateStorefront(templateRevalidationPaths(loaded.template));
      reply.header("cache-control", "no-store");
      return result;
    },
  );

  app.post(
    "/templates/:id/rollback",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Publish a new version copied from an earlier immutable version",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          version: z.number().int().positive(),
          changeSummary: z.string().max(500).optional(),
        }),
        response: {
          200: z.object({ published: templateVersionSummarySchema }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const published = await db.transaction(async (tx) => {
        const [template] = await tx
          .select()
          .from(templates)
          .where(eq(templates.id, request.params.id))
          .limit(1)
          .for("update");
        if (!template) throw new HttpError(404, "Template not found.");
        const [source] = await tx
          .select()
          .from(templateVersions)
          .where(
            and(
              eq(templateVersions.templateId, template.id),
              eq(templateVersions.version, request.body.version),
            ),
          )
          .limit(1);
        if (!source) throw new HttpError(404, "That template version does not exist.");

        await tx
          .update(templateVersions)
          .set({ status: "archived" })
          .where(
            and(
              eq(templateVersions.templateId, template.id),
              eq(templateVersions.status, "published"),
            ),
          );
        await tx
          .update(templateVersions)
          .set({
            status: "archived",
            changeSummary: "Superseded by rollback",
            updatedAt: new Date(),
          })
          .where(
            and(eq(templateVersions.templateId, template.id), eq(templateVersions.status, "draft")),
          );
        const version = await nextDraftVersion(tx as unknown as Database, template.id);
        const document = ensureTemplateOriginIds(
          structuredClone(source.document) as unknown as PhotoBookDocument,
        );
        document.template = { id: template.id, name: template.name, version };
        const now = new Date();
        const sourceVariants = parseStoredVariants(source.variants);
        const clonedVariants = Object.fromEntries(
          Object.entries(sourceVariants).map(([key, variant]) => [
            key,
            {
              ...variant,
              document: {
                ...ensureTemplateOriginIds(structuredClone(variant.document)),
                template: document.template,
              },
            },
          ]),
        ) as Record<string, TemplateSizeVariant>;
        const [created] = await tx
          .insert(templateVersions)
          .values({
            templateId: template.id,
            version,
            status: "published",
            document: document as unknown as Record<string, unknown>,
            baseSizeId: source.baseSizeId ?? document.product.size,
            variants: clonedVariants as unknown as Record<string, unknown>,
            changeSummary:
              request.body.changeSummary ?? `Roll back to version ${request.body.version}`,
            createdBy: admin.userId,
            publishedBy: admin.userId,
            publishedAt: now,
          })
          .returning();
        if (!created) throw new HttpError(500, "Could not roll back the template.");
        await tx
          .update(templates)
          .set({
            status: "published",
            metadata: {
              ...template.metadata,
              reviewStatus: "published",
              publishedAt: now.toISOString(),
              publishedVersion: created.version,
              rolledBackFrom: request.body.version,
            },
            updatedAt: now,
          })
          .where(eq(templates.id, template.id));
        await writeAudit(tx as unknown as Database, {
          actorUserId: admin.userId,
          action: "template.rollback",
          entityType: "template",
          entityId: template.id,
          requestId: request.id,
          metadata: { fromVersion: request.body.version, toVersion: created.version },
        });
        return created;
      });

      const loaded = await loadAdminTemplate(db, request.params.id);
      await revalidateStorefront(templateRevalidationPaths(loaded.template));
      reply.header("cache-control", "no-store");
      return { published: versionSummary(published) };
    },
  );

  app.post(
    "/templates/:id/unpublish",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Hide a published template from the storefront without deleting versions",
        params: z.object({ id: z.uuid() }),
        body: z.object({ reason: z.string().max(500).optional() }).default({}),
        response: { 200: adminTemplateSummarySchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const [template] = await db
        .select()
        .from(templates)
        .where(eq(templates.id, request.params.id))
        .limit(1);
      if (!template) throw new HttpError(404, "Template not found.");
      const [updated] = await db
        .update(templates)
        .set({
          status: "unpublished",
          metadata: {
            ...template.metadata,
            previousStatus: template.status,
            unpublishedAt: new Date().toISOString(),
            unpublishedReason: request.body.reason ?? null,
            updatedBy: admin.email,
          },
          updatedAt: new Date(),
        })
        .where(eq(templates.id, template.id))
        .returning();
      if (!updated) throw new HttpError(500, "Could not unpublish the template.");
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "template.unpublish",
        entityType: "template",
        entityId: template.id,
        requestId: request.id,
        before: { status: template.status },
        after: { status: updated.status },
        metadata: { reason: request.body.reason ?? null },
      });
      const loaded = await loadAdminTemplate(db, template.id);
      await revalidateStorefront(templateRevalidationPaths(loaded.template));
      reply.header("cache-control", "no-store");
      return summaryFromVersionRows(
        loaded.template,
        loaded.series,
        loaded.versions,
        0,
        loaded.media,
      );
    },
  );

  app.post(
    "/templates/:id/archive",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Archive a template while keeping existing projects renderable",
        params: z.object({ id: z.uuid() }),
        response: { 200: adminTemplateSummarySchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const [template] = await db
        .select()
        .from(templates)
        .where(eq(templates.id, request.params.id))
        .limit(1);
      if (!template) throw new HttpError(404, "Template not found.");
      const [updated] = await db
        .update(templates)
        .set({
          status: "archived",
          metadata: {
            ...template.metadata,
            previousStatus: template.status,
            archivedAt: new Date().toISOString(),
            updatedBy: admin.email,
          },
          updatedAt: new Date(),
        })
        .where(eq(templates.id, template.id))
        .returning();
      if (!updated) throw new HttpError(500, "Could not archive the template.");
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "template.archive",
        entityType: "template",
        entityId: template.id,
        requestId: request.id,
        before: { status: template.status },
        after: { status: updated.status },
      });
      const loaded = await loadAdminTemplate(db, template.id);
      await revalidateStorefront(templateRevalidationPaths(loaded.template));
      reply.header("cache-control", "no-store");
      return summaryFromVersionRows(
        loaded.template,
        loaded.series,
        loaded.versions,
        0,
        loaded.media,
      );
    },
  );

  app.post(
    "/templates/:id/restore",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Restore an archived or unpublished template",
        params: z.object({ id: z.uuid() }),
        response: { 200: adminTemplateSummarySchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const loaded = await loadAdminTemplate(db, request.params.id);
      const hasPublished = loaded.versions.some((version) => version.status === "published");
      const [updated] = await db
        .update(templates)
        .set({
          status: hasPublished ? "unpublished" : "draft",
          metadata: {
            ...loaded.template.metadata,
            restoredAt: new Date().toISOString(),
            updatedBy: admin.email,
          },
          updatedAt: new Date(),
        })
        .where(eq(templates.id, loaded.template.id))
        .returning();
      if (!updated) throw new HttpError(500, "Could not restore the template.");
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "template.restore",
        entityType: "template",
        entityId: updated.id,
        requestId: request.id,
        before: { status: loaded.template.status },
        after: { status: updated.status },
      });
      const next = await loadAdminTemplate(db, updated.id);
      await revalidateStorefront(templateRevalidationPaths(next.template));
      reply.header("cache-control", "no-store");
      return summaryFromVersionRows(next.template, next.series, next.versions, 0, next.media);
    },
  );

  app.delete(
    "/templates/:id",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Soft-delete used templates; hard-delete never-published drafts",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ deleted: z.boolean(), archived: z.boolean() }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const loaded = await loadAdminTemplate(db, request.params.id);
      const [{ total = 0 } = { total: 0 }] = await db
        .select({ total: count() })
        .from(projects)
        .where(eq(projects.templateId, loaded.template.id));
      const everPublished = loaded.versions.some(
        (version) => version.status === "published" || version.publishedAt !== null,
      );
      if (Number(total) > 0 || everPublished) {
        await db
          .update(templates)
          .set({
            status: "archived",
            metadata: {
              ...loaded.template.metadata,
              archivedAt: new Date().toISOString(),
              deleteReason: "Template has history or projects",
              updatedBy: admin.email,
            },
            updatedAt: new Date(),
          })
          .where(eq(templates.id, loaded.template.id));
        await writeAudit(db, {
          actorUserId: admin.userId,
          action: "template.archive",
          entityType: "template",
          entityId: loaded.template.id,
          requestId: request.id,
          metadata: { projectUsage: Number(total), everPublished },
        });
        await revalidateStorefront(templateRevalidationPaths(loaded.template));
        reply.header("cache-control", "no-store");
        return { deleted: false, archived: true };
      }
      await db.delete(templates).where(eq(templates.id, loaded.template.id));
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "template.delete",
        entityType: "template",
        entityId: loaded.template.id,
        requestId: request.id,
        before: { name: loaded.template.name, slug: loaded.template.slug },
      });
      await revalidateStorefront(templateRevalidationPaths(loaded.template));
      reply.header("cache-control", "no-store");
      return { deleted: true, archived: false };
    },
  );

  app.post(
    "/templates/:id/duplicate",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Duplicate a template for a variant, with optional text/place/accent replacement",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          name: z.string().min(1).max(120),
          slug: z.string().min(1).max(100).optional(),
          titleFrom: z.string().max(120).optional(),
          titleTo: z.string().max(120).optional(),
          place: z.string().max(120).optional(),
          accentColor: hexColorSchema.optional(),
          seriesId: z.uuid().optional(),
        }),
        response: { 201: adminTemplateDetailSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const source = await loadAdminTemplate(db, request.params.id);
      const slug = slugify(request.body.slug ?? request.body.name);
      if (!slug) throw new HttpError(400, "The template needs a usable slug.");
      const [duplicate] = await db
        .select({ id: templates.id })
        .from(templates)
        .where(eq(templates.slug, slug))
        .limit(1);
      if (duplicate) throw new HttpError(409, "A template with that slug already exists.");
      const version =
        source.versions.find((entry) => entry.status === "draft") ??
        source.versions.find((entry) => entry.status === "published") ??
        source.versions[0];
      if (!version) throw new HttpError(409, "The source template has no version to copy.");
      const sourceGroups = await db
        .select({ groupId: templateGroups.groupId })
        .from(templateGroups)
        .where(eq(templateGroups.templateId, source.template.id));

      await syncPrintSettings(db);
      const created = await db.transaction(async (tx) => {
        const [template] = await tx
          .insert(templates)
          .values({
            key: `template.admin.${slug}`,
            slug,
            seriesId: request.body.seriesId ?? source.template.seriesId,
            themeId: source.template.themeId,
            name: request.body.name,
            description: source.template.description,
            coverImageUrl: source.template.coverImageUrl,
            priceFromMinor: source.template.priceFromMinor,
            currency: source.template.currency,
            status: "draft",
            isCustom: source.template.isCustom,
            sortOrder: source.template.sortOrder + 1,
            tags: source.template.tags,
            gallery: source.template.gallery,
            availableSizes: source.template.availableSizes,
            availableBindings: source.template.availableBindings,
            offerAutoAdaptedSizes: source.template.offerAutoAdaptedSizes,
            minPages: source.template.minPages,
            maxPages: source.template.maxPages,
            featured: false,
            translationKey: `template.${slug}`,
            assetIds: source.template.assetIds,
            metadata: {
              ...source.template.metadata,
              duplicatedFrom: source.template.id,
              createdBy: admin.userId,
              updatedBy: admin.email,
            },
          })
          .returning();
        if (!template) throw new HttpError(500, "Could not duplicate the template.");
        if (sourceGroups.length > 0) {
          await tx.insert(templateGroups).values(
            sourceGroups.map((entry, index) => ({
              templateId: template.id,
              groupId: entry.groupId,
              isPrimary: index === 0,
            })),
          );
        }
        let raw = JSON.stringify(version.document);
        if (request.body.titleFrom && request.body.titleTo) {
          raw = raw.replaceAll(request.body.titleFrom, request.body.titleTo);
        }
        if (request.body.place) raw = raw.replaceAll("{{place}}", request.body.place);
        const document = JSON.parse(raw) as PhotoBookDocument;
        if (request.body.accentColor) {
          document.theme.accentColors = [
            request.body.accentColor,
            document.theme.accentColors[1] ?? request.body.accentColor,
            document.theme.accentColors[2] ?? request.body.accentColor,
          ];
        }
        document.template = { id: template.id, name: request.body.name, version: 1 };
        document.projectId = `template:${template.id}`;
        const duplicatedVariants = Object.fromEntries(
          Object.entries(parseStoredVariants(version.variants)).map(([key, variant]) => [
            key,
            {
              ...variant,
              document: {
                ...ensureTemplateOriginIds(structuredClone(variant.document)),
                projectId: document.projectId,
                template: document.template,
              },
            },
          ]),
        ) as Record<string, TemplateSizeVariant>;
        await tx.insert(templateVersions).values({
          templateId: template.id,
          version: 1,
          status: "draft",
          document: document as unknown as Record<string, unknown>,
          baseSizeId: version.baseSizeId ?? document.product.size,
          variants: duplicatedVariants as unknown as Record<string, unknown>,
          changeSummary: `Duplicated from ${source.template.name}`,
          createdBy: admin.userId,
        });
        await writeAudit(tx as unknown as Database, {
          actorUserId: admin.userId,
          action: "template.duplicate",
          entityType: "template",
          entityId: template.id,
          requestId: request.id,
          metadata: { sourceTemplateId: source.template.id, replacements: request.body },
        });
        return template;
      });
      const loaded = await loadAdminTemplate(db, created.id);
      const draft = loaded.versions.find((entry) => entry.status === "draft") ?? null;
      const published = loaded.versions.find((entry) => entry.status === "published") ?? null;
      reply.header("cache-control", "no-store");
      reply.code(201);
      return {
        ...summaryFromVersionRows(loaded.template, loaded.series, loaded.versions, 0, loaded.media),
        groups: [],
        versions: loaded.versions.map(versionSummary),
        draft: draft ? versionWithDocument(draft) : null,
        published: published ? versionWithDocument(published) : null,
      };
    },
  );

  app.post(
    "/templates/:id/preview",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Fill a template with synthetic test photos without saving a project",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          photoCount: z.union([z.literal(12), z.literal(20), z.literal(40), z.literal(100)]),
          orientation: z.enum(["mixed", "portrait", "landscape"]).default("mixed"),
          document: z.unknown().optional(),
        }),
        response: {
          200: z.object({
            document: z.record(z.string(), z.unknown()),
            warnings: z.array(z.object({ code: z.string(), message: z.string() })),
            stats: z.object({
              photoCount: z.number().int(),
              used: z.number().int(),
              unused: z.number().int(),
              duplicatedSpreads: z.number().int(),
              removedSpreads: z.number().int(),
            }),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const source = await loadAdminTemplate(db, request.params.id);
      const version =
        source.versions.find((entry) => entry.status === "draft") ??
        source.versions.find((entry) => entry.status === "published");
      if (!version && !request.body.document) {
        throw new HttpError(409, "Save a draft before previewing this template.");
      }
      const document = request.body.document
        ? await assertTemplateDocument(request.body.document, source.template.id)
        : documentSchema.parse(version!.document);
      const photos = Array.from({ length: request.body.photoCount }, (_, index) => {
        const landscape =
          request.body.orientation === "landscape" ||
          (request.body.orientation === "mixed" && index % 3 !== 0);
        return {
          id: `test-photo-${index + 1}`,
          width: landscape ? 4000 : 3000,
          height: landscape ? 3000 : 4000,
          capturedAt: new Date(Date.UTC(2024, 4, 1 + index)).toISOString(),
          blurScore: 80 + (index % 7) * 10,
          warnings: index % 9 === 0 ? [{ code: "blurry" }] : [],
        };
      });
      const result = autofillDocument(document, photos, {
        title: source.template.name,
        place: source.template.name,
        mode: "auto",
      });
      reply.header("cache-control", "no-store");
      return {
        document: result.document as unknown as Record<string, unknown>,
        warnings: result.warnings,
        stats: {
          photoCount: request.body.photoCount,
          used: result.usedPhotoIds.length,
          unused: result.unusedPhotoIds.length,
          duplicatedSpreads: result.duplicatedSpreads,
          removedSpreads: result.removedSpreads,
        },
      };
    },
  );

  app.post(
    "/templates/bulk",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Bulk unpublish or archive templates",
        body: z.object({
          ids: z.array(z.uuid()).min(1).max(100),
          action: z.enum(["unpublish", "archive", "restore"]),
        }),
        response: {
          200: z.object({ updated: z.number().int(), ids: z.array(z.string()) }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const ids = [...new Set(request.body.ids)];
      const status =
        request.body.action === "archive"
          ? "archived"
          : request.body.action === "unpublish"
            ? "unpublished"
            : "draft";
      await db
        .update(templates)
        .set({
          status,
          updatedAt: new Date(),
          metadata: sql`${templates.metadata} || ${JSON.stringify({ updatedBy: admin.email })}::jsonb`,
        })
        .where(inArray(templates.id, ids));
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: `template.bulk_${request.body.action}`,
        entityType: "template",
        requestId: request.id,
        metadata: { ids },
      });
      await revalidateStorefront(["/", "/templates", "/admin/templates"]);
      reply.header("cache-control", "no-store");
      return { updated: ids.length, ids };
    },
  );

  app.get(
    "/projects",
    {
      schema: {
        tags: ["admin-projects"],
        summary: "Customer projects visible to designers and admins",
        querystring: z.object({
          q: z.string().max(120).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(100),
        }),
        response: {
          200: z.object({
            items: z.array(
              z.object({
                id: z.string(),
                title: z.string(),
                ownerEmail: z.string().nullable(),
                guest: z.boolean(),
                templateName: z.string().nullable(),
                templateSlug: z.string().nullable(),
                status: z.enum(["draft", "archived"]),
                lastEditedAt: z.string(),
                createdAt: z.string(),
              }),
            ),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const conditions = [isNull(projects.deletedAt)];
      if (request.query.q) {
        const term = `%${request.query.q.trim()}%`;
        conditions.push(or(ilike(projects.title, term), ilike(users.email, term))!);
      }
      const rows = await db
        .select({
          id: projects.id,
          title: projects.title,
          ownerEmail: users.email,
          guestSessionId: projects.guestSessionId,
          templateName: templates.name,
          templateSlug: templates.slug,
          status: projects.status,
          lastEditedAt: projects.lastEditedAt,
          createdAt: projects.createdAt,
        })
        .from(projects)
        .leftJoin(users, eq(projects.userId, users.id))
        .leftJoin(templates, eq(projects.templateId, templates.id))
        .where(and(...conditions))
        .orderBy(desc(projects.lastEditedAt))
        .limit(request.query.limit);
      reply.header("cache-control", "no-store");
      return {
        items: rows.map((row) => ({
          id: row.id,
          title: row.title,
          ownerEmail: row.ownerEmail,
          guest: Boolean(row.guestSessionId),
          templateName: row.templateName,
          templateSlug: row.templateSlug,
          status: row.status,
          lastEditedAt: row.lastEditedAt.toISOString(),
          createdAt: row.createdAt.toISOString(),
        })),
      };
    },
  );

  app.get(
    "/projects/:id",
    {
      schema: {
        tags: ["admin-projects"],
        summary: "Customer project access summary for staff",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({
            id: z.string(),
            title: z.string(),
            ownerEmail: z.string().nullable(),
            guest: z.boolean(),
            templateName: z.string().nullable(),
            templateSlug: z.string().nullable(),
            status: z.enum(["draft", "archived"]),
            productConfig: z.record(z.string(), z.unknown()),
            lastEditedAt: z.string(),
            createdAt: z.string(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const [row] = await db
        .select({
          id: projects.id,
          title: projects.title,
          ownerEmail: users.email,
          guestSessionId: projects.guestSessionId,
          templateName: templates.name,
          templateSlug: templates.slug,
          status: projects.status,
          productConfig: projects.productConfig,
          lastEditedAt: projects.lastEditedAt,
          createdAt: projects.createdAt,
        })
        .from(projects)
        .leftJoin(users, eq(projects.userId, users.id))
        .leftJoin(templates, eq(projects.templateId, templates.id))
        .where(and(eq(projects.id, request.params.id), isNull(projects.deletedAt)))
        .limit(1);
      if (!row) throw new HttpError(404, "Project not found.");
      reply.header("cache-control", "no-store");
      return {
        id: row.id,
        title: row.title,
        ownerEmail: row.ownerEmail,
        guest: Boolean(row.guestSessionId),
        templateName: row.templateName,
        templateSlug: row.templateSlug,
        status: row.status,
        productConfig: row.productConfig,
        lastEditedAt: row.lastEditedAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
      };
    },
  );

  app.post(
    "/projects/:id/access",
    {
      schema: {
        tags: ["admin-projects"],
        summary: "Audit and open a customer project as staff",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ projectId: z.string(), editorUrl: z.string() }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const [project] = await db
        .select({ id: projects.id, ownerId: projects.userId, title: projects.title })
        .from(projects)
        .where(and(eq(projects.id, request.params.id), isNull(projects.deletedAt)))
        .limit(1);
      if (!project) throw new HttpError(404, "Project not found.");
      await writeAudit(db, {
        actorUserId: session.userId,
        action: "project.staff_access",
        entityType: "project",
        entityId: project.id,
        requestId: request.id,
        metadata: {
          role: session.role,
          ownerId: project.ownerId,
          selfOwned: project.ownerId === session.userId,
        },
      });
      reply.header("cache-control", "no-store");
      return {
        projectId: project.id,
        editorUrl: `/projects/${project.id}/editor`,
      };
    },
  );

  async function loadVariantDraft(db: Database, templateId: string, requireDraft = true) {
    const loaded = await loadAdminTemplate(db, templateId);
    if (!loaded) throw new HttpError(404, "Template not found.");
    const draft = loaded.versions.find((entry) => entry.status === "draft") ?? null;
    if (requireDraft && !draft) {
      throw new HttpError(409, "Create a draft revision before editing size variants.");
    }
    return { loaded, draft };
  }

  function totalPageCount(document: PhotoBookDocument): number {
    return document.spreads.reduce((total, spread) => total + spread.pages.length, 0);
  }

  async function saveDraftVariants(
    tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
    draftId: string,
    variants: TemplateVariants,
    now: Date,
  ) {
    const [updated] = await tx
      .update(templateVersions)
      .set({ variants: variants as unknown as Record<string, unknown>, updatedAt: now })
      .where(eq(templateVersions.id, draftId))
      .returning();
    if (!updated) throw new HttpError(500, "Could not save template size variants.");
    return updated;
  }

  app.get(
    "/templates/:id/variant-matrix",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Pages x sizes variant matrix with status, review and issue counts",
        params: z.object({ id: z.uuid() }),
        response: { 200: templateVariantMatrixResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const { loaded, draft } = await loadVariantDraft(db, request.params.id, false);
      const version = draft ?? loaded.versions.find((entry) => entry.status === "published");
      if (!version)
        throw new HttpError(404, "Template has no version to build a variant matrix from.");
      const baseDocument = ensureTemplateOriginIds(documentSchema.parse(version.document));
      const variants = parseStoredVariants(version.variants);
      const state = await loadPrintOfferState(db);
      const matrix = computePrintabilityMatrix(state.rules);
      const binding = baseDocument.product.binding;
      const cover = baseDocument.product.coverType;
      const offerAuto = loaded.template.offerAutoAdaptedSizes;
      const sizes = [...state.rules.sizes].sort(
        (left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key),
      );
      const baseIssues = validateTemplateDocument(baseDocument);
      const baseCritical = baseIssues.filter((issue) => issue.severity === "critical").length;
      const baseWarnings = baseIssues.filter((issue) => issue.severity === "warning").length;
      const columns = sizes.map((size) => {
        const sizeRule = getSize(size.key, state.rules);
        const bindingAllowed = sizeRule.allowedBindings.includes(binding);
        const matrixResult = matrix[matrixKey(size.key, binding, cover)];
        const combination = state.combinations.find(
          (entry) =>
            entry.sizeKey === size.key && entry.bindingKey === binding && entry.coverKey === cover,
        );
        const enabled = Boolean(combination?.enabled);
        const printable = Boolean(matrixResult?.applicable && matrixResult.printable);
        const readyToGenerate =
          size.enabled &&
          bindingAllowed &&
          enabled &&
          Boolean(matrixResult?.applicable) &&
          printable;
        const needsSetup = [
          ...(bindingAllowed ? [] : [`Binding ${binding} is not allowed for ${size.label}.`]),
          ...(combination ? [] : ["This size/binding/cover combination has not been configured."]),
          ...(combination && !combination.enabled ? ["The combination is disabled."] : []),
          ...(matrixResult?.applicable && !matrixResult.printable
            ? [matrixResult.reason || "No current printer/finisher can produce this combination."]
            : []),
          ...(readyToGenerate ? [] : ["Configure/enable matching equipment before generating."]),
        ];
        if (size.key === baseDocument.product.size) {
          return {
            sizeKey: size.key,
            label: size.label,
            enabled: size.enabled,
            bindingAllowed,
            printable,
            inHouse: Boolean(matrixResult?.inHouse),
            readyToGenerate,
            needsSetup,
            row: {
              sizeKey: size.key,
              status: "reviewed" as const,
              hasVariant: true,
              needsReviewCount: 0,
              lockedCount: 0,
              baseChangedCount: 0,
              issueCount: baseIssues.length,
              pageCount: totalPageCount(baseDocument),
              outOfDatePageKeys: [],
              variantCriticalIssues: baseCritical,
              variantWarningIssues: baseWarnings,
              offered: true,
            },
          };
        }
        const variant = variants[size.key] ?? null;
        const row = buildTemplateVariantMatrixRow(baseDocument, loaded.template.id, variant, {
          offerAutoAdaptedSizes: offerAuto,
          rules: state.rules,
        });
        return {
          sizeKey: size.key,
          label: size.label,
          enabled: size.enabled,
          bindingAllowed,
          printable,
          inHouse: Boolean(matrixResult?.inHouse),
          readyToGenerate,
          needsSetup,
          row: { ...row, sizeKey: size.key },
        };
      });

      const rows = [...templatePageEntries(baseDocument, state.rules).values()].map((entry) => ({
        spreadId: entry.spread.id,
        spreadLabel: entry.isCover
          ? `Cover · ${entry.page.label ?? "Page"}`
          : `Spread ${entry.spreadIndex} · ${entry.page.label ?? "Page"}`,
        pageKey: entry.pageKey,
        isCover: entry.isCover,
        cells: columns.map((column) => {
          if (column.sizeKey === baseDocument.product.size) {
            return {
              sizeKey: column.sizeKey,
              status: "reviewed" as const,
              adaptation: "auto" as const,
              needsReview: false,
              baseChanged: false,
              issueCount: 0,
              tier: "uniform" as const,
            };
          }
          const variant = variants[column.sizeKey];
          if (!variant) {
            return {
              sizeKey: column.sizeKey,
              status: "missing" as const,
              adaptation: null,
              needsReview: false,
              baseChanged: false,
              issueCount: 0,
              tier: null,
            };
          }
          const meta = variant.pages[entry.pageKey];
          const outOfDate = variantOutOfDatePageKeys(baseDocument, variant, state.rules).includes(
            entry.pageKey,
          );
          const baseChanged = Boolean(meta?.baseChanged || outOfDate);
          const needsReview = Boolean(meta?.needsReview || meta?.baseChanged || outOfDate);
          const status = (() => {
            if (variant.status === "unavailable") return "unavailable" as const;
            if (meta?.adaptation === "locked") return "locked" as const;
            if (variant.status === "reviewed") return "reviewed" as const;
            if (needsReview) return "needs_review" as const;
            if (variant.status === "custom") return "custom" as const;
            return "auto" as const;
          })();
          return {
            sizeKey: column.sizeKey,
            status,
            adaptation: meta?.adaptation ?? null,
            needsReview,
            baseChanged,
            issueCount: meta?.issueCount ?? 0,
            tier: meta?.tier ?? null,
          };
        }),
      }));

      reply.header("cache-control", "no-store");
      return {
        templateId: loaded.template.id,
        baseSizeId: baseDocument.product.size,
        offerAutoAdaptedSizes: offerAuto,
        binding,
        cover,
        pageCount: totalPageCount(baseDocument),
        columns,
        rows,
      };
    },
  );

  app.post(
    "/templates/:id/variants/generate",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Generate or regenerate template size variants",
        params: z.object({ id: z.uuid() }),
        body: z
          .object({
            sizes: z.array(z.string().min(1).max(64)).max(50).optional(),
            all: z.boolean().optional(),
          })
          .optional(),
        response: { 200: templateVariantResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const { draft } = await loadVariantDraft(db, request.params.id);
      const state = await loadPrintOfferState(db);
      const baseDocument = ensureTemplateOriginIds(documentSchema.parse(draft!.document));
      const existingVariants = parseStoredVariants(draft!.variants);
      const binding = baseDocument.product.binding;
      const cover = baseDocument.product.coverType;
      const matrix = computePrintabilityMatrix(state.rules);
      const requested = request.body?.sizes?.length
        ? [...new Set(request.body.sizes)]
        : state.rules.sizes.map((size) => size.key);
      const generated: string[] = [];
      const skipped: Array<{ sizeKey: string; reason: string }> = [];
      const nowIso = new Date().toISOString();
      const variants = { ...existingVariants };

      for (const sizeKey of requested) {
        if (sizeKey === baseDocument.product.size) {
          skipped.push({
            sizeKey,
            reason: "The base size is edited as the base template document.",
          });
          continue;
        }
        const sizeRule = state.rules.sizes.find((size) => size.key === sizeKey);
        if (!sizeRule) {
          skipped.push({ sizeKey, reason: "Unknown print size." });
          continue;
        }
        if (!sizeRule.allowedBindings.includes(binding)) {
          skipped.push({ sizeKey, reason: `Binding ${binding} is not allowed for this size.` });
          continue;
        }
        const matrixResult = matrix[matrixKey(sizeKey, binding, cover)];
        const combination = state.combinations.find(
          (entry) =>
            entry.sizeKey === sizeKey && entry.bindingKey === binding && entry.coverKey === cover,
        );
        const ready = Boolean(
          sizeRule.enabled &&
          combination?.enabled &&
          matrixResult?.applicable &&
          matrixResult.printable,
        );
        if (!ready || !matrixResult?.applicable) {
          skipped.push({
            sizeKey,
            reason: matrixResult?.applicable
              ? "Not ready to generate until this size, binding and cover combination is enabled and printable."
              : "Combination is not applicable for this binding and cover.",
          });
          continue;
        }
        variants[sizeKey] = regenerateTemplateSizeVariant(
          baseDocument,
          variants[sizeKey] ?? null,
          sizeKey,
          { rules: state.rules, now: nowIso },
        );
        generated.push(sizeKey);
      }

      const saved = await db.transaction(async (tx) => {
        const updated = await saveDraftVariants(tx, draft!.id, variants, new Date(nowIso));
        await writeAudit(tx as unknown as Database, {
          actorUserId: session.userId,
          action: "template.variants.generate",
          entityType: "template",
          entityId: request.params.id,
          requestId: request.id,
          before: { sizes: Object.keys(existingVariants) },
          after: { generated, skipped, sizes: Object.keys(variants) },
        });
        return updated;
      });
      reply.header("cache-control", "no-store");
      return { draft: versionWithDocument(saved), generated, skipped };
    },
  );

  app.patch(
    "/templates/:id/variants/:size",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Update a template size variant document, status or page locks",
        params: z.object({ id: z.uuid(), size: z.string().min(1).max(64) }),
        body: z.object({
          document: z.unknown().optional(),
          status: z.enum(["auto", "reviewed", "custom", "unavailable"]).optional(),
          pages: z
            .record(z.string(), z.object({ adaptation: z.enum(["auto", "locked"]).optional() }))
            .optional(),
        }),
        response: { 200: templateVariantResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const { draft } = await loadVariantDraft(db, request.params.id);
      const baseDocument = ensureTemplateOriginIds(documentSchema.parse(draft!.document));
      const state = await loadPrintOfferState(db);
      const variants = parseStoredVariants(draft!.variants);
      let variant = variants[request.params.size];
      if (!variant) throw new HttpError(404, "That template size variant has not been generated.");
      if (
        request.body.document === undefined &&
        request.body.status === undefined &&
        request.body.pages === undefined
      ) {
        throw new HttpError(400, "Provide a variant document, status or page updates.");
      }
      const nowIso = new Date().toISOString();
      if (request.body.document !== undefined) {
        const document = await assertTemplateDocument(request.body.document, request.params.id);
        if (document.product.size !== request.params.size) {
          throw new HttpError(400, "The variant document size must match the variant size.");
        }
        variant = updateTemplateVariantDocument(variant, document, nowIso);
      }
      if (request.body.status !== undefined) {
        variant =
          request.body.status === "reviewed"
            ? markTemplateVariantReviewed(variant, baseDocument, {
                rules: state.rules,
                now: nowIso,
              })
            : setTemplateVariantStatus(variant, request.body.status, nowIso);
      }
      if (request.body.pages) {
        for (const [pageKey, patch] of Object.entries(request.body.pages)) {
          if (!pageKey) continue;
          if (patch.adaptation) {
            variant = lockTemplateVariantPage(
              variant,
              pageKey,
              patch.adaptation === "locked",
              nowIso,
            );
          }
        }
      }
      const mismatch = validateTemplateSizeVariant(variant, request.params.id).filter(
        (issue) =>
          issue.code === "variant-template-mismatch" || issue.code === "variant-size-mismatch",
      );
      if (mismatch.length > 0)
        throw new HttpError(400, mismatch.map((issue) => issue.message).join(" "));
      const nextVariants = { ...variants, [request.params.size]: variant };
      const saved = await db.transaction(async (tx) => {
        const updated = await saveDraftVariants(tx, draft!.id, nextVariants, new Date(nowIso));
        await writeAudit(tx as unknown as Database, {
          actorUserId: session.userId,
          action: "template.variant.update",
          entityType: "template",
          entityId: request.params.id,
          requestId: request.id,
          before: {
            size: request.params.size,
            status: variants[request.params.size]?.status ?? null,
          },
          after: { size: request.params.size, status: variant.status },
        });
        return updated;
      });
      reply.header("cache-control", "no-store");
      return {
        draft: versionWithDocument(saved),
        variant: variant as unknown as Record<string, unknown>,
      };
    },
  );

  app.post(
    "/templates/:id/variants/:size/adapt",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Re-adapt a template size variant or one page",
        params: z.object({ id: z.uuid(), size: z.string().min(1).max(64) }),
        body: z.object({ pageKey: z.string().min(1).max(120).optional() }).optional(),
        response: { 200: templateVariantResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const { draft } = await loadVariantDraft(db, request.params.id);
      const baseDocument = ensureTemplateOriginIds(documentSchema.parse(draft!.document));
      const state = await loadPrintOfferState(db);
      if (request.params.size === baseDocument.product.size) {
        throw new HttpError(400, "The base size is edited directly in the base template document.");
      }
      const sizeRule = state.rules.sizes.find((size) => size.key === request.params.size);
      if (!sizeRule) throw new HttpError(404, "Unknown print size.");
      const variants = parseStoredVariants(draft!.variants);
      const existing = variants[request.params.size] ?? null;
      const nowIso = new Date().toISOString();
      let variant: TemplateSizeVariant;
      if (request.body?.pageKey) {
        if (!existing)
          throw new HttpError(404, "Generate the size variant before re-adapting a page.");
        if (!existing.pages[request.body.pageKey]) {
          throw new HttpError(404, "That page does not exist in the size variant.");
        }
        variant = readaptTemplateVariantPage(baseDocument, existing, request.body.pageKey, {
          rules: state.rules,
          now: nowIso,
        });
      } else {
        variant = regenerateTemplateSizeVariant(baseDocument, existing, request.params.size, {
          rules: state.rules,
          now: nowIso,
        });
      }
      const nextVariants = { ...variants, [request.params.size]: variant };
      const saved = await db.transaction(async (tx) => {
        const updated = await saveDraftVariants(tx, draft!.id, nextVariants, new Date(nowIso));
        await writeAudit(tx as unknown as Database, {
          actorUserId: session.userId,
          action: request.body?.pageKey
            ? "template.variant.page.readapt"
            : "template.variant.readapt",
          entityType: "template",
          entityId: request.params.id,
          requestId: request.id,
          after: { size: request.params.size, pageKey: request.body?.pageKey ?? null },
        });
        return updated;
      });
      reply.header("cache-control", "no-store");
      return {
        draft: versionWithDocument(saved),
        variant: variant as unknown as Record<string, unknown>,
      };
    },
  );

  app.patch(
    "/templates/:id/variants/:size/pages/:pageKey",
    {
      schema: {
        tags: ["admin-templates"],
        summary: "Lock or unlock one page in a template size variant",
        params: z.object({
          id: z.uuid(),
          size: z.string().min(1).max(64),
          pageKey: z.string().min(1).max(120),
        }),
        body: z.object({ adaptation: z.enum(["auto", "locked"]) }),
        response: { 200: templateVariantResponseSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const { draft } = await loadVariantDraft(db, request.params.id);
      const variants = parseStoredVariants(draft!.variants);
      const existing = variants[request.params.size];
      if (!existing) throw new HttpError(404, "That template size variant has not been generated.");
      if (!existing.pages[request.params.pageKey]) {
        throw new HttpError(404, "That page does not exist in the size variant.");
      }
      const nowIso = new Date().toISOString();
      const variant = lockTemplateVariantPage(
        existing,
        request.params.pageKey,
        request.body.adaptation === "locked",
        nowIso,
      );
      const nextVariants = { ...variants, [request.params.size]: variant };
      const saved = await db.transaction(async (tx) => {
        const updated = await saveDraftVariants(tx, draft!.id, nextVariants, new Date(nowIso));
        await writeAudit(tx as unknown as Database, {
          actorUserId: session.userId,
          action:
            request.body.adaptation === "locked"
              ? "template.variant.page.lock"
              : "template.variant.page.unlock",
          entityType: "template",
          entityId: request.params.id,
          requestId: request.id,
          after: { size: request.params.size, pageKey: request.params.pageKey },
        });
        return updated;
      });
      reply.header("cache-control", "no-store");
      return {
        draft: versionWithDocument(saved),
        variant: variant as unknown as Record<string, unknown>,
      };
    },
  );

  app.get(
    "/catalog/taxonomy",
    {
      schema: {
        tags: ["admin-catalog"],
        summary: "Catalog groups and series available for template assignment",
        response: {
          200: z.object({
            groups: z.array(
              z.object({
                id: z.string(),
                key: z.string(),
                slug: z.string(),
                name: z.string(),
                description: z.string().nullable(),
                kind: z.enum(["group", "subgroup"]),
                parentId: z.string().nullable(),
                sortOrder: z.number().int(),
                isActive: z.boolean(),
              }),
            ),
            series: z.array(
              z.object({
                id: z.string(),
                key: z.string(),
                slug: z.string(),
                name: z.string(),
                description: z.string().nullable(),
                sortOrder: z.number().int(),
                isActive: z.boolean(),
              }),
            ),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const [groupRows, seriesRows] = await Promise.all([
        db
          .select()
          .from(catalogGroups)
          .orderBy(asc(catalogGroups.sortOrder), asc(catalogGroups.name)),
        db.select().from(series).orderBy(asc(series.sortOrder), asc(series.name)),
      ]);
      reply.header("cache-control", "no-store");
      return {
        groups: groupRows.map((row) => ({
          id: row.id,
          key: row.key,
          slug: row.slug,
          name: row.name,
          description: row.description,
          kind: row.kind,
          parentId: row.parentId,
          sortOrder: row.sortOrder,
          isActive: row.isActive,
        })),
        series: seriesRows.map((row) => ({
          id: row.id,
          key: row.key,
          slug: row.slug,
          name: row.name,
          description: row.description,
          sortOrder: row.sortOrder,
          isActive: row.isActive,
        })),
      };
    },
  );

  app.post(
    "/catalog/groups",
    {
      schema: {
        tags: ["admin-catalog"],
        summary: "Create a catalog group or gift-recipient subgroup",
        body: z.object({
          name: z.string().min(1).max(120),
          slug: z.string().min(1).max(100).optional(),
          description: z.string().max(1000).nullable().optional(),
          kind: z.enum(["group", "subgroup"]).default("group"),
          parentId: z.uuid().nullable().optional(),
          sortOrder: z.number().int().min(-10000).max(10000).default(0),
          isActive: z.boolean().default(true),
        }),
        response: {
          201: z.object({
            id: z.string(),
            key: z.string(),
            slug: z.string(),
            name: z.string(),
            kind: z.enum(["group", "subgroup"]),
            parentId: z.string().nullable(),
            sortOrder: z.number().int(),
            isActive: z.boolean(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const slug = slugify(request.body.slug ?? request.body.name);
      if (!slug) throw new HttpError(400, "The group needs a usable slug.");
      if (request.body.kind === "subgroup" && !request.body.parentId) {
        throw new HttpError(400, "Choose a parent group for a subgroup.");
      }
      const [duplicate] = await db
        .select({ id: catalogGroups.id })
        .from(catalogGroups)
        .where(or(eq(catalogGroups.slug, slug), eq(catalogGroups.key, `group.${slug}`)))
        .limit(1);
      if (duplicate) throw new HttpError(409, "A catalog group with that slug already exists.");
      const [created] = await db
        .insert(catalogGroups)
        .values({
          key: `group.${slug}`,
          slug,
          name: request.body.name,
          description: request.body.description ?? null,
          kind: request.body.kind,
          parentId: request.body.parentId ?? null,
          sortOrder: request.body.sortOrder,
          isActive: request.body.isActive,
        })
        .returning();
      if (!created) throw new HttpError(500, "Could not create the catalog group.");
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "catalog.group.create",
        entityType: "catalog_group",
        entityId: created.id,
        requestId: request.id,
        after: request.body,
      });
      reply.header("cache-control", "no-store");
      reply.code(201);
      return {
        id: created.id,
        key: created.key,
        slug: created.slug,
        name: created.name,
        kind: created.kind,
        parentId: created.parentId,
        sortOrder: created.sortOrder,
        isActive: created.isActive,
      };
    },
  );

  app.post(
    "/catalog/series",
    {
      schema: {
        tags: ["admin-catalog"],
        summary: "Create a catalog series",
        body: z.object({
          name: z.string().min(1).max(120),
          slug: z.string().min(1).max(100).optional(),
          description: z.string().max(1000).nullable().optional(),
          sortOrder: z.number().int().min(-10000).max(10000).default(0),
          isActive: z.boolean().default(true),
        }),
        response: {
          201: z.object({
            id: z.string(),
            key: z.string(),
            slug: z.string(),
            name: z.string(),
            sortOrder: z.number().int(),
            isActive: z.boolean(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const slug = slugify(request.body.slug ?? request.body.name);
      if (!slug) throw new HttpError(400, "The series needs a usable slug.");
      const [duplicate] = await db
        .select({ id: series.id })
        .from(series)
        .where(or(eq(series.slug, slug), eq(series.key, `series.${slug}`)))
        .limit(1);
      if (duplicate) throw new HttpError(409, "A series with that slug already exists.");
      const [created] = await db
        .insert(series)
        .values({
          key: `series.${slug}`,
          slug,
          name: request.body.name,
          description: request.body.description ?? null,
          sortOrder: request.body.sortOrder,
          isActive: request.body.isActive,
        })
        .returning();
      if (!created) throw new HttpError(500, "Could not create the series.");
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "catalog.series.create",
        entityType: "series",
        entityId: created.id,
        requestId: request.id,
        after: request.body,
      });
      reply.header("cache-control", "no-store");
      reply.code(201);
      return {
        id: created.id,
        key: created.key,
        slug: created.slug,
        name: created.name,
        sortOrder: created.sortOrder,
        isActive: created.isActive,
      };
    },
  );

  app.patch(
    "/catalog/groups/:id",
    {
      schema: {
        tags: ["admin-catalog"],
        summary: "Rename, reorder or hide a catalog group",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          name: z.string().min(1).max(120).optional(),
          description: z.string().max(1000).nullable().optional(),
          sortOrder: z.number().int().min(-10000).max(10000).optional(),
          isActive: z.boolean().optional(),
        }),
        response: {
          200: z.object({
            id: z.string(),
            name: z.string(),
            sortOrder: z.number().int(),
            isActive: z.boolean(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      if (request.body.isActive !== undefined && session.role !== "admin") {
        throw new AuthorizationError(403, "forbidden", "Only an admin can hide catalog groups.");
      }
      const [current] = await db
        .select()
        .from(catalogGroups)
        .where(eq(catalogGroups.id, request.params.id))
        .limit(1);
      if (!current) throw new HttpError(404, "Catalog group not found.");
      const [updated] = await db
        .update(catalogGroups)
        .set({
          ...(request.body.name ? { name: request.body.name } : {}),
          ...(request.body.description !== undefined
            ? { description: request.body.description }
            : {}),
          ...(request.body.sortOrder !== undefined ? { sortOrder: request.body.sortOrder } : {}),
          ...(request.body.isActive !== undefined ? { isActive: request.body.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(eq(catalogGroups.id, current.id))
        .returning();
      if (!updated) throw new HttpError(500, "Could not update the catalog group.");
      await writeAudit(db, {
        actorUserId: session.userId,
        action: "catalog.group.update",
        entityType: "catalog_group",
        entityId: current.id,
        requestId: request.id,
        before: { name: current.name, sortOrder: current.sortOrder, isActive: current.isActive },
        after: request.body,
      });
      reply.header("cache-control", "no-store");
      return {
        id: updated.id,
        name: updated.name,
        sortOrder: updated.sortOrder,
        isActive: updated.isActive,
      };
    },
  );

  app.patch(
    "/catalog/series/:id",
    {
      schema: {
        tags: ["admin-catalog"],
        summary: "Rename, reorder or hide a series",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          name: z.string().min(1).max(120).optional(),
          description: z.string().max(1000).nullable().optional(),
          sortOrder: z.number().int().min(-10000).max(10000).optional(),
          isActive: z.boolean().optional(),
        }),
        response: {
          200: z.object({
            id: z.string(),
            name: z.string(),
            sortOrder: z.number().int(),
            isActive: z.boolean(),
          }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      if (request.body.isActive !== undefined && session.role !== "admin") {
        throw new AuthorizationError(403, "forbidden", "Only an admin can hide series.");
      }
      const [current] = await db
        .select()
        .from(series)
        .where(eq(series.id, request.params.id))
        .limit(1);
      if (!current) throw new HttpError(404, "Series not found.");
      const [updated] = await db
        .update(series)
        .set({
          ...(request.body.name ? { name: request.body.name } : {}),
          ...(request.body.description !== undefined
            ? { description: request.body.description }
            : {}),
          ...(request.body.sortOrder !== undefined ? { sortOrder: request.body.sortOrder } : {}),
          ...(request.body.isActive !== undefined ? { isActive: request.body.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(eq(series.id, current.id))
        .returning();
      if (!updated) throw new HttpError(500, "Could not update the series.");
      await writeAudit(db, {
        actorUserId: session.userId,
        action: "catalog.series.update",
        entityType: "series",
        entityId: current.id,
        requestId: request.id,
        before: { name: current.name, sortOrder: current.sortOrder, isActive: current.isActive },
        after: request.body,
      });
      reply.header("cache-control", "no-store");
      return {
        id: updated.id,
        name: updated.name,
        sortOrder: updated.sortOrder,
        isActive: updated.isActive,
      };
    },
  );
};
