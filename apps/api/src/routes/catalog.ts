import {
  computePrintabilityMatrix,
  matrixKey,
  templateVariantIsOffered,
  templateVariantsSchema,
} from "@photobook/document";
import { formatMoney } from "@photobook/pricing";
import type { Database } from "@photobook/db";
import {
  catalogGroups,
  series,
  templates,
  templateGroups,
  templateVersions,
} from "@photobook/db/schema";
import { and, asc, count, desc, eq, exists, gt, ilike, inArray, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

import { env } from "../env";
import { loadAssetsByIds, signAssetVariant } from "../lib/admin-assets";
import { loadPrintOfferState } from "../lib/print-offers";
import { resolveTemplatePreviewPhotos } from "../lib/template-preview";
import { decodeCursor, encodeCursor, HttpError, requireDatabase } from "../lib/http";
import {
  catalogGroupsResponseSchema,
  catalogSeriesResponseSchema,
  catalogTemplatesQuerySchema,
  catalogTemplatesResponseSchema,
  problemResponses,
  templateDetailSchema,
  templateParamsSchema,
  type CatalogTemplatesQuery,
} from "../schemas";

function galleryAssetItems(value: unknown): Array<{ assetId: string; alt: string }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    return typeof item.assetId === "string" && typeof item.alt === "string"
      ? [{ assetId: item.assetId, alt: item.alt }]
      : [];
  });
}

function priceFormatted(amountMinor: number, currency: string): string {
  try {
    return formatMoney(amountMinor, { currency: currency.trim(), locale: env.DEFAULT_LOCALE });
  } catch {
    return formatMoney(amountMinor, { currency: "ETB", locale: env.DEFAULT_LOCALE });
  }
}

async function groupRowsForTemplates(
  db: Database,
  templateIds: string[],
): Promise<Map<string, Array<{ key: string; slug: string; name: string }>>> {
  const map = new Map<string, Array<{ key: string; slug: string; name: string }>>();
  if (templateIds.length === 0) {
    return map;
  }

  const rows = await db
    .select({
      templateId: templateGroups.templateId,
      key: catalogGroups.key,
      slug: catalogGroups.slug,
      name: catalogGroups.name,
    })
    .from(templateGroups)
    .innerJoin(catalogGroups, eq(templateGroups.groupId, catalogGroups.id))
    .where(inArray(templateGroups.templateId, templateIds))
    .orderBy(asc(catalogGroups.sortOrder), asc(catalogGroups.name));

  for (const row of rows) {
    const existing = map.get(row.templateId) ?? [];
    existing.push({ key: row.key, slug: row.slug, name: row.name });
    map.set(row.templateId, existing);
  }

  return map;
}

type OfferedSizeVersion = {
  document: Record<string, unknown>;
  baseSizeId: string | null;
  variants: Record<string, unknown> | null;
};

function offeredSizesForVersion(
  version: OfferedSizeVersion,
  offerAutoAdaptedSizes: boolean,
  offerState: Awaited<ReturnType<typeof loadPrintOfferState>>,
): Array<{ key: string; label: string }> {
  const document = version.document as {
    product?: { size?: string; binding?: string; coverType?: string };
  };
  const baseSizeId = version.baseSizeId ?? document.product?.size ?? "20x20";
  const binding = document.product?.binding ?? "";
  const cover = document.product?.coverType ?? "";
  const parsedVariants = templateVariantsSchema.safeParse(version.variants ?? {});
  const variants = parsedVariants.success ? parsedVariants.data : {};
  const matrix = computePrintabilityMatrix(offerState.rules);
  const keys = [baseSizeId];
  for (const [sizeKey, variant] of Object.entries(variants)) {
    if (sizeKey === baseSizeId) continue;
    if (templateVariantIsOffered(variant, offerAutoAdaptedSizes)) keys.push(sizeKey);
  }
  const result: Array<{ key: string; label: string }> = [];
  for (const sizeKey of keys) {
    const size = offerState.rules.sizes.find((entry) => entry.key === sizeKey);
    if (!size || !size.enabled || !size.allowedBindings.includes(binding as never)) continue;
    const combination = offerState.combinations.find(
      (entry) =>
        entry.sizeKey === sizeKey && entry.bindingKey === binding && entry.coverKey === cover,
    );
    const printable = matrix[matrixKey(sizeKey, binding as never, cover as never)];
    if (!combination?.enabled || !printable?.applicable || !printable.printable) continue;
    result.push({ key: size.key, label: size.label });
  }
  return result;
}

function buildTemplateConditions(query: CatalogTemplatesQuery) {
  const conditions = [eq(templates.status, "published"), eq(series.isActive, true)];

  if (query.group) {
    conditions.push(
      exists(
        sql`(
          SELECT 1
          FROM ${templateGroups}
          INNER JOIN ${catalogGroups} ON ${templateGroups.groupId} = ${catalogGroups.id}
          WHERE ${templateGroups.templateId} = ${templates.id}
            AND (${catalogGroups.slug} = ${query.group} OR ${catalogGroups.key} = ${query.group})
        )`,
      ),
    );
  }

  if (query.series) {
    conditions.push(or(eq(series.slug, query.series), eq(series.key, query.series))!);
  }

  if (query.q) {
    const pattern = `%${query.q.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
    conditions.push(or(ilike(templates.name, pattern), ilike(templates.description, pattern))!);
  }

  return conditions;
}

export const catalogRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/groups",
    {
      schema: {
        tags: ["catalog"],
        summary: "Catalog groups and recipient/country subgroups",
        response: { 200: catalogGroupsResponseSchema, ...problemResponses },
      },
    },
    async () => {
      const db = requireDatabase(app);
      const groups = await db
        .select()
        .from(catalogGroups)
        .where(eq(catalogGroups.isActive, true))
        .orderBy(asc(catalogGroups.sortOrder), asc(catalogGroups.name));

      const counts = await db
        .select({ groupId: templateGroups.groupId, total: count() })
        .from(templateGroups)
        .innerJoin(templates, eq(templateGroups.templateId, templates.id))
        .where(eq(templates.status, "published"))
        .groupBy(templateGroups.groupId);
      const countMap = new Map(counts.map((row) => [row.groupId, Number(row.total)]));

      const toRef = (group: (typeof groups)[number]) => ({
        key: group.key,
        slug: group.slug,
        name: group.name,
        description: group.description,
        templateCount: countMap.get(group.id) ?? 0,
      });

      const parents = groups
        .filter((group) => group.kind === "group")
        .map((group) => ({
          ...toRef(group),
          kind: group.kind,
          children: groups
            .filter((child) => child.parentId === group.id)
            .map((child) => toRef(child)),
        }));

      return { items: parents };
    },
  );

  app.get(
    "/series",
    {
      schema: {
        tags: ["catalog"],
        summary: "Catalog series with published template counts",
        response: { 200: catalogSeriesResponseSchema, ...problemResponses },
      },
    },
    async () => {
      const db = requireDatabase(app);
      const rows = await db
        .select({
          key: series.key,
          slug: series.slug,
          name: series.name,
          description: series.description,
          heroImageUrl: series.heroImageUrl,
          templateCount: count(templates.id),
        })
        .from(series)
        .leftJoin(
          templates,
          and(eq(templates.seriesId, series.id), eq(templates.status, "published")),
        )
        .where(eq(series.isActive, true))
        .groupBy(
          series.id,
          series.key,
          series.slug,
          series.name,
          series.description,
          series.heroImageUrl,
          series.sortOrder,
        )
        .orderBy(asc(series.sortOrder), asc(series.name));

      return {
        items: rows.map((row) => ({ ...row, templateCount: Number(row.templateCount) })),
      };
    },
  );

  app.get(
    "/templates",
    {
      schema: {
        tags: ["catalog"],
        summary: "Browse published templates",
        description:
          "Cursor pagination over sort order and UUIDv7 id. Filter by group (including recipient/country subgroups), series, or free-text name/description.",
        querystring: catalogTemplatesQuerySchema,
        response: { 200: catalogTemplatesResponseSchema, ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      const query = request.query;
      const conditions = buildTemplateConditions(query);

      const totalResult = await db
        .select({ total: count() })
        .from(templates)
        .innerJoin(series, eq(templates.seriesId, series.id))
        .where(and(...conditions));
      const total = Number(totalResult[0]?.total ?? 0);

      if (query.cursor) {
        const cursor = decodeCursor(query.cursor);
        conditions.push(
          or(
            gt(templates.sortOrder, cursor.sortOrder),
            and(eq(templates.sortOrder, cursor.sortOrder), gt(templates.id, cursor.id)),
          )!,
        );
      }

      const rows = await db
        .select({
          id: templates.id,
          key: templates.key,
          slug: templates.slug,
          name: templates.name,
          description: templates.description,
          coverImageUrl: templates.coverImageUrl,
          coverAssetId: templates.coverAssetId,
          priceFromMinor: templates.priceFromMinor,
          currency: templates.currency,
          isCustom: templates.isCustom,
          offerAutoAdaptedSizes: templates.offerAutoAdaptedSizes,
          sortOrder: templates.sortOrder,
          seriesKey: series.key,
          seriesSlug: series.slug,
          seriesName: series.name,
        })
        .from(templates)
        .innerJoin(series, eq(templates.seriesId, series.id))
        .where(and(...conditions))
        .orderBy(asc(templates.sortOrder), asc(templates.id))
        .limit(query.limit + 1);

      const hasMore = rows.length > query.limit;
      const page = hasMore ? rows.slice(0, query.limit) : rows;
      const groupMap = await groupRowsForTemplates(
        db,
        page.map((row) => row.id),
      );
      const last = page.at(-1);
      const [coverAssets, pageVersions, offerState] = await Promise.all([
        loadAssetsByIds(
          db,
          page.flatMap((row) => (row.coverAssetId ? [row.coverAssetId] : [])),
        ),
        page.length > 0
          ? db
              .select({
                templateId: templateVersions.templateId,
                document: templateVersions.document,
                baseSizeId: templateVersions.baseSizeId,
                variants: templateVersions.variants,
              })
              .from(templateVersions)
              .where(
                and(
                  inArray(
                    templateVersions.templateId,
                    page.map((row) => row.id),
                  ),
                  eq(templateVersions.status, "published"),
                ),
              )
          : Promise.resolve([]),
        loadPrintOfferState(db),
      ]);
      const publishedVersionByTemplate = new Map(
        pageVersions.map((entry) => [entry.templateId, entry]),
      );

      return {
        items: await Promise.all(
          page.map(async (row) => {
            const cover = row.coverAssetId ? coverAssets.get(row.coverAssetId) : null;
            const publishedVersion = publishedVersionByTemplate.get(row.id);
            return {
              id: row.id,
              key: row.key,
              slug: row.slug,
              name: row.name,
              description: row.description,
              coverImageUrl: cover ? await signAssetVariant(cover, "card") : row.coverImageUrl,
              priceFromMinor: row.priceFromMinor,
              currency: row.currency.trim(),
              priceFormatted: priceFormatted(row.priceFromMinor, row.currency),
              isCustom: row.isCustom,
              availableSizes: publishedVersion
                ? offeredSizesForVersion(publishedVersion, row.offerAutoAdaptedSizes, offerState)
                : [],
              series: {
                key: row.seriesKey,
                slug: row.seriesSlug,
                name: row.seriesName,
              },
              groups: groupMap.get(row.id) ?? [],
            };
          }),
        ),
        nextCursor:
          hasMore && last ? encodeCursor({ sortOrder: last.sortOrder, id: last.id }) : null,
        total,
      };
    },
  );

  app.get(
    "/templates/:slug",
    {
      schema: {
        tags: ["catalog"],
        summary: "Published template detail",
        params: templateParamsSchema,
        response: { 200: templateDetailSchema, ...problemResponses },
      },
    },
    async (request) => {
      const db = requireDatabase(app);
      const [row] = await db
        .select({
          id: templates.id,
          key: templates.key,
          slug: templates.slug,
          name: templates.name,
          description: templates.description,
          coverImageUrl: templates.coverImageUrl,
          coverAssetId: templates.coverAssetId,
          coverAlt: templates.coverAlt,
          coverFocusX: templates.coverFocusX,
          coverFocusY: templates.coverFocusY,
          galleryAssets: templates.galleryAssets,
          priceFromMinor: templates.priceFromMinor,
          currency: templates.currency,
          isCustom: templates.isCustom,
          offerAutoAdaptedSizes: templates.offerAutoAdaptedSizes,
          metadata: templates.metadata,
          seriesKey: series.key,
          seriesSlug: series.slug,
          seriesName: series.name,
        })
        .from(templates)
        .innerJoin(series, eq(templates.seriesId, series.id))
        .where(
          and(
            eq(templates.slug, request.params.slug),
            eq(templates.status, "published"),
            eq(series.isActive, true),
          ),
        )
        .limit(1);

      if (!row) {
        throw new HttpError(404, "Template not found.");
      }

      const gallery = galleryAssetItems(row.galleryAssets);
      const mediaAssets = await loadAssetsByIds(db, [
        ...(row.coverAssetId ? [row.coverAssetId] : []),
        ...gallery.map((item) => item.assetId),
      ]);
      const cover = row.coverAssetId ? mediaAssets.get(row.coverAssetId) : null;
      const galleryUrls = (
        await Promise.all(
          gallery.map(async (item) => {
            const asset = mediaAssets.get(item.assetId);
            return asset ? signAssetVariant(asset, "detail") : "";
          }),
        )
      ).filter(Boolean);

      const [groupMap, publishedVersion, offerState] = await Promise.all([
        groupRowsForTemplates(db, [row.id]),
        db
          .select({
            version: templateVersions.version,
            publishedAt: templateVersions.publishedAt,
            document: templateVersions.document,
            baseSizeId: templateVersions.baseSizeId,
            variants: templateVersions.variants,
          })
          .from(templateVersions)
          .where(
            and(eq(templateVersions.templateId, row.id), eq(templateVersions.status, "published")),
          )
          .orderBy(desc(templateVersions.version))
          .limit(1)
          .then((rows) => rows[0] ?? null),
        loadPrintOfferState(db),
      ]);

      const availableSizes = publishedVersion
        ? offeredSizesForVersion(publishedVersion, row.offerAutoAdaptedSizes, offerState)
        : [];

      return {
        id: row.id,
        key: row.key,
        slug: row.slug,
        name: row.name,
        description: row.description,
        coverImageUrl: cover ? await signAssetVariant(cover, "card") : row.coverImageUrl,
        priceFromMinor: row.priceFromMinor,
        currency: row.currency.trim(),
        priceFormatted: priceFormatted(row.priceFromMinor, row.currency),
        isCustom: row.isCustom,
        metadata: galleryUrls.length > 0 ? { ...row.metadata, gallery: galleryUrls } : row.metadata,
        series: {
          key: row.seriesKey,
          slug: row.seriesSlug,
          name: row.seriesName,
        },
        groups: groupMap.get(row.id) ?? [],
        availableSizes,
        publishedVersion: publishedVersion
          ? {
              version: publishedVersion.version,
              publishedAt: publishedVersion.publishedAt?.toISOString() ?? null,
            }
          : null,
        preview: publishedVersion
          ? {
              version: publishedVersion.version,
              publishedAt: publishedVersion.publishedAt?.toISOString() ?? null,
              document: publishedVersion.document,
              photos: await resolveTemplatePreviewPhotos(db, publishedVersion.document),
            }
          : null,
      };
    },
  );
};
