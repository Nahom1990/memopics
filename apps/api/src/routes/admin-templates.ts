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
  createTemplateDocument,
  defaultThemes,
  documentSchema,
  validateTemplateDocument,
  type PhotoBookDocument,
  type Theme,
} from "@photobook/document";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import {
  assertSameOrigin,
  requireAdminMutation,
  resolvePrivilegedSession,
  writeAudit,
} from "../lib/admin-security";
import { HttpError, requireDatabase } from "../lib/http";
import { problemResponses, productConfigSchema } from "../schemas";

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
  status: z.enum(["draft", "published", "archived"]),
  isCustom: z.boolean(),
  sortOrder: z.number().int(),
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
  status: z.enum(["draft", "published", "archived"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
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
  };
}

function versionWithDocument(row: typeof templateVersions.$inferSelect) {
  return { ...versionSummary(row), document: row.document };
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
    },
    ...(background &&
    typeof background === "object" &&
    "type" in background &&
    (background.type === "color" || background.type === "pattern" || background.type === "image")
      ? { background: background as Theme["background"] }
      : {}),
    stickerIds: stickers.length > 0 ? stickers : (fallback.stickerIds ?? []),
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

function summaryFromVersionRows(
  template: typeof templates.$inferSelect,
  templateSeries: { id: string; key: string; slug: string; name: string },
  versions: Array<typeof templateVersions.$inferSelect>,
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
          200: z.object({ items: z.array(adminTemplateSummarySchema) }),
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
        conditions.push(or(ilike(templates.name, term), ilike(templates.slug, term))!);
      }
      if (request.query.status) conditions.push(eq(templates.status, request.query.status));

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
        .orderBy(asc(templates.sortOrder), asc(templates.name))
        .limit(request.query.limit);
      const versions = await versionsForTemplates(
        db,
        rows.map((row) => row.template.id),
      );
      reply.header("cache-control", "no-store");
      return {
        items: rows.map((row) =>
          summaryFromVersionRows(row.template, row.series, versions.get(row.template.id) ?? []),
        ),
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
            metadata: { ...(request.body.metadata ?? {}), createdBy: session.userId },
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
        versions: versions.map(versionSummary),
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
          status: z.enum(["draft", "published", "archived"]).optional(),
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
        request.body.groupIds !== undefined;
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
            ...(request.body.metadata
              ? { metadata: { ...current.metadata, ...request.body.metadata } }
              : {}),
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
        const critical = issues.filter((issue) => issue.severity === "critical");
        const warnings = issues.filter((issue) => issue.severity === "warning");
        const notes = issues.filter((issue) => issue.severity === "info");
        if (critical.length > 0) {
          throw new HttpError(400, critical.map((issue) => issue.message).join(" "));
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
          },
        });
        return { published: versionSummary(published), warnings: [...warnings, ...notes] };
      });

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

      reply.header("cache-control", "no-store");
      return { published: versionSummary(published) };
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
      const rows = await db
        .select()
        .from(templateAssets)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(templateAssets.createdAt))
        .limit(200);
      reply.header("cache-control", "no-store");
      return {
        items: rows.map((row) => ({
          ...row,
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
          isActive: z.boolean().optional(),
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
          ...(request.body.isActive !== undefined ? { isActive: request.body.isActive } : {}),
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
      reply.header("cache-control", "no-store");
      return {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      };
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
