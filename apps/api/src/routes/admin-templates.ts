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
  createTemplateDocument,
  defaultThemes,
  documentSchema,
  hexColorSchema,
  validateTemplateDocument,
  type PhotoBookDocument,
  type Theme,
} from "@photobook/document";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import {
  assertSameOrigin,
  requireAdminMutation,
  resolvePrivilegedSession,
  writeAudit,
} from "../lib/admin-security";
import { HttpError, requireDatabase } from "../lib/http";
import { revalidateStorefront, templateRevalidationPaths } from "../lib/revalidate";
import { sanitiseSvg } from "../lib/svg";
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
  diff: versionDiffSchema.nullable().optional(),
});

const templateVersionDocumentSchema = templateVersionSummarySchema.extend({
  document: z.record(z.string(), z.unknown()),
});

const adminTemplateSummarySchema = z.object({
  id: z.string(),
  key: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  coverImageUrl: z.string(),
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

const assetUrlSchema = z
  .url()
  .max(2000)
  .refine((value) => /^https?:\/\//i.test(value), "Use an http(s) URL.");

const assetSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["sticker", "background", "sample_photo", "logo", "font"]),
  url: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  widthPx: z.number().int().nullable(),
  heightPx: z.number().int().nullable(),
  licence: z.string(),
  licenceUrl: z.string().nullable(),
  attribution: z.string().nullable(),
  tags: z.array(z.unknown()),
  publicUse: z.boolean(),
  sanitised: z.boolean(),
  metadata: z.record(z.string(), z.unknown()),
  usageCount: z.number().int().default(0),
  isActive: z.boolean(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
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

function versionSummary(row: typeof templateVersions.$inferSelect) {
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
  };
}

function versionWithDocument(row: typeof templateVersions.$inferSelect) {
  return { ...versionSummary(row), document: row.document };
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
) {
  return {
    id: template.id,
    key: template.key,
    slug: template.slug,
    name: template.name,
    description: template.description,
    coverImageUrl: template.coverImageUrl,
    priceFromMinor: template.priceFromMinor,
    currency: template.currency.trim(),
    status: template.status,
    isCustom: template.isCustom,
    sortOrder: template.sortOrder,
    featured: template.featured,
    tags: stringArray(template.tags),
    gallery: stringArray(template.gallery),
    availableSizes: stringArray(template.availableSizes),
    availableBindings: stringArray(template.availableBindings),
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
  return { ...row, versions };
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
  return parsed;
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
      reply.header("cache-control", "no-store");
      return {
        items: rows.map((row) =>
          summaryFromVersionRows(
            row.template,
            row.series,
            versions.get(row.template.id) ?? [],
            usage.get(row.template.id) ?? 0,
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

        const document = createTemplateDocument({
          templateId: template.id,
          name: template.name,
          config,
          theme: themeDefinition,
        });
        await tx.insert(templateVersions).values({
          templateId: template.id,
          version: 1,
          status: "draft",
          document: document as unknown as Record<string, unknown>,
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
        ...summaryFromVersionRows(loaded.template, loaded.series, versions),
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
        ...summaryFromVersionRows(loaded.template, loaded.series, versions),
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
        request.body.featured !== undefined;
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
        ...summaryFromVersionRows(loaded.template, loaded.series, loaded.versions),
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
        summary: "Save the template draft document",
        params: z.object({ id: z.uuid() }),
        body: z.object({ document: z.unknown() }),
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
          const [updated] = await tx
            .update(templateVersions)
            .set({
              document: document as unknown as Record<string, unknown>,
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
      return summaryFromVersionRows(loaded.template, loaded.series, loaded.versions);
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
        const issues = validateTemplateDocument(parsed);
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
        const document = structuredClone(source.document) as unknown as PhotoBookDocument;
        document.template = { id: template.id, name: template.name, version };
        const now = new Date();
        const [created] = await tx
          .insert(templateVersions)
          .values({
            templateId: template.id,
            version,
            status: "published",
            document: document as unknown as Record<string, unknown>,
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
      return summaryFromVersionRows(loaded.template, loaded.series, loaded.versions);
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
      return summaryFromVersionRows(loaded.template, loaded.series, loaded.versions);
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
      return summaryFromVersionRows(next.template, next.series, next.versions, 0);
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
        await tx.insert(templateVersions).values({
          templateId: template.id,
          version: 1,
          status: "draft",
          document: document as unknown as Record<string, unknown>,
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
        ...summaryFromVersionRows(loaded.template, loaded.series, loaded.versions),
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
    "/assets",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "List reusable template assets and licences",
        querystring: z.object({
          kind: z.enum(["sticker", "background", "sample_photo", "logo", "font"]).optional(),
          q: z.string().max(120).optional(),
        }),
        response: {
          200: z.object({ items: z.array(assetSchema) }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      await resolvePrivilegedSession(request, db);
      const conditions = [];
      if (request.query.kind) conditions.push(eq(templateAssets.kind, request.query.kind));
      if (request.query.q) {
        const term = `%${request.query.q.trim()}%`;
        conditions.push(
          or(
            ilike(templateAssets.name, term),
            ilike(templateAssets.licence, term),
            ilike(templateAssets.attribution, term),
          )!,
        );
      }
      const [rows, templateAssetRows] = await Promise.all([
        db
          .select()
          .from(templateAssets)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(desc(templateAssets.createdAt))
          .limit(200),
        db.select({ assetIds: templates.assetIds }).from(templates),
      ]);
      const usage = new Map<string, number>();
      for (const template of templateAssetRows) {
        for (const id of stringArray(template.assetIds)) {
          usage.set(id, (usage.get(id) ?? 0) + 1);
        }
      }
      reply.header("cache-control", "no-store");
      return {
        items: rows.map((row) => ({
          ...row,
          usageCount: usage.get(row.id) ?? 0,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        })),
      };
    },
  );

  app.post(
    "/assets",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "Register an asset with a licence and optional attribution",
        body: z.object({
          name: z.string().min(1).max(160),
          kind: z.enum(["sticker", "background", "sample_photo", "logo", "font"]),
          url: assetUrlSchema,
          mimeType: z.string().min(1).max(120),
          sizeBytes: z.number().int().nonnegative().default(0),
          widthPx: z.number().int().positive().nullable().optional(),
          heightPx: z.number().int().positive().nullable().optional(),
          licence: z.string().trim().min(1).max(160),
          licenceUrl: assetUrlSchema.nullable().optional(),
          attribution: z.string().max(300).nullable().optional(),
          tags: z.array(z.string().max(40)).max(20).default([]),
          publicUse: z.boolean().default(true),
          metadata: z.record(z.string(), z.unknown()).optional(),
        }),
        response: { 201: assetSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const [asset] = await db
        .insert(templateAssets)
        .values({
          name: request.body.name,
          kind: request.body.kind,
          url: request.body.url,
          mimeType: request.body.mimeType,
          sizeBytes: request.body.sizeBytes,
          widthPx: request.body.widthPx ?? null,
          heightPx: request.body.heightPx ?? null,
          licence: request.body.licence.trim(),
          licenceUrl: request.body.licenceUrl ?? null,
          attribution: request.body.attribution ?? null,
          tags: request.body.tags,
          publicUse: request.body.publicUse,
          sanitised: request.body.mimeType.includes("svg"),
          metadata: request.body.metadata ?? {},
          createdBy: session.userId,
        })
        .returning();
      if (!asset) throw new HttpError(500, "Could not add the asset.");
      await writeAudit(db, {
        actorUserId: session.userId,
        action: "template.asset.create",
        entityType: "template_asset",
        entityId: asset.id,
        requestId: request.id,
        after: { name: asset.name, kind: asset.kind, licence: asset.licence },
      });
      reply.header("cache-control", "no-store");
      reply.code(201);
      return {
        ...asset,
        usageCount: 0,
        createdAt: asset.createdAt.toISOString(),
        updatedAt: asset.updatedAt.toISOString(),
      };
    },
  );

  app.patch(
    "/assets/:id",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "Update asset metadata or archive an asset",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          name: z.string().min(1).max(160).optional(),
          url: assetUrlSchema.optional(),
          mimeType: z.string().min(1).max(120).optional(),
          licence: z.string().trim().min(1).max(160).optional(),
          licenceUrl: assetUrlSchema.nullable().optional(),
          attribution: z.string().max(300).nullable().optional(),
          tags: z.array(z.string().max(40)).max(20).optional(),
          publicUse: z.boolean().optional(),
          isActive: z.boolean().optional(),
          metadata: z.record(z.string(), z.unknown()).optional(),
        }),
        response: { 200: assetSchema, ...problemResponses },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      assertSameOrigin(request);
      const session = await resolvePrivilegedSession(request, db);
      const [current] = await db
        .select()
        .from(templateAssets)
        .where(eq(templateAssets.id, request.params.id))
        .limit(1);
      if (!current) throw new HttpError(404, "Asset not found.");
      const [updated] = await db
        .update(templateAssets)
        .set({
          ...(request.body.name ? { name: request.body.name } : {}),
          ...(request.body.url ? { url: request.body.url } : {}),
          ...(request.body.mimeType ? { mimeType: request.body.mimeType } : {}),
          ...(request.body.licence ? { licence: request.body.licence.trim() } : {}),
          ...(request.body.licenceUrl !== undefined ? { licenceUrl: request.body.licenceUrl } : {}),
          ...(request.body.attribution !== undefined
            ? { attribution: request.body.attribution }
            : {}),
          ...(request.body.tags ? { tags: request.body.tags } : {}),
          ...(request.body.publicUse !== undefined ? { publicUse: request.body.publicUse } : {}),
          ...(request.body.isActive !== undefined ? { isActive: request.body.isActive } : {}),
          ...(request.body.metadata
            ? { metadata: { ...current.metadata, ...request.body.metadata } }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(templateAssets.id, current.id))
        .returning();
      if (!updated) throw new HttpError(500, "Could not update the asset.");
      await writeAudit(db, {
        actorUserId: session.userId,
        action: "template.asset.update",
        entityType: "template_asset",
        entityId: current.id,
        requestId: request.id,
        before: { name: current.name, licence: current.licence, isActive: current.isActive },
        after: request.body,
      });
      const templateRows = await db.select({ assetIds: templates.assetIds }).from(templates);
      const usageCount = templateRows.filter((row) =>
        stringArray(row.assetIds).includes(current.id),
      ).length;
      reply.header("cache-control", "no-store");
      return {
        ...updated,
        usageCount,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      };
    },
  );

  app.post(
    "/assets/sanitise-svg",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "Sanitise an SVG before registering it as a template asset",
        body: z.object({ svg: z.string().min(1).max(2_000_000) }),
        response: {
          200: z.object({ svg: z.string(), removed: z.array(z.string()) }),
          ...problemResponses,
        },
      },
    },
    async (request) => {
      try {
        return sanitiseSvg(request.body.svg);
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : "Invalid SVG.");
      }
    },
  );

  app.delete(
    "/assets/:id",
    {
      schema: {
        tags: ["admin-assets"],
        summary: "Archive an asset, refusing deletion when a template still uses it",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ archived: z.boolean(), usageCount: z.number().int() }),
          ...problemResponses,
        },
      },
    },
    async (request, reply) => {
      const db = requireDatabase(app);
      const admin = await requireAdminMutation(request, db);
      const [asset] = await db
        .select()
        .from(templateAssets)
        .where(eq(templateAssets.id, request.params.id))
        .limit(1);
      if (!asset) throw new HttpError(404, "Asset not found.");
      const templateRows = await db.select({ assetIds: templates.assetIds }).from(templates);
      const usageCount = templateRows.filter((row) =>
        stringArray(row.assetIds).includes(asset.id),
      ).length;
      if (usageCount > 0) {
        await db
          .update(templateAssets)
          .set({ isActive: false, updatedAt: new Date() })
          .where(eq(templateAssets.id, asset.id));
        await writeAudit(db, {
          actorUserId: admin.userId,
          action: "template.asset.archive",
          entityType: "template_asset",
          entityId: asset.id,
          requestId: request.id,
          metadata: { usageCount, reason: "Still used by templates" },
        });
        reply.header("cache-control", "no-store");
        return { archived: true, usageCount };
      }
      await db.delete(templateAssets).where(eq(templateAssets.id, asset.id));
      await writeAudit(db, {
        actorUserId: admin.userId,
        action: "template.asset.delete",
        entityType: "template_asset",
        entityId: asset.id,
        requestId: request.id,
        before: { name: asset.name, licence: asset.licence },
      });
      reply.header("cache-control", "no-store");
      return { archived: false, usageCount: 0 };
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
